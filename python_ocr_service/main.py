import os
import io
import time
import asyncio
import requests
import numpy as np
import cv2
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel
from typing import List, Optional, Dict
from paddleocr import PaddleOCR
from PIL import Image
from rapidfuzz import process, fuzz

import config

app = FastAPI(title="Image OCR Service")

print("Initializing PaddleOCR (CPU mode) as Detector & Recognizer...")
ocr = PaddleOCR(
    use_textline_orientation=True, 
    lang='vi', 
    enable_mkldnn=False,
    text_det_unclip_ratio=1.8,
    text_det_limit_side_len=1920,
    text_det_thresh=config.DET_THRESH
)

print(f"Initializing VietOCR ({config.VIETOCR_MODEL}) as Recognizer...")
from vietocr.tool.predictor import Predictor
from vietocr.tool.config import Cfg
v_config = Cfg.load_config_from_name(config.VIETOCR_MODEL)
v_config['device'] = 'cpu'
v_config['predictor']['beamsearch'] = False # Disable beamsearch explicitly
vietocr_detector = Predictor(v_config)

DOMAIN_DICT = [
    "BỘ GIÁO DỤC VÀ ĐÀO TẠO",
    "TRƯỜNG CAO ĐẲNG NGHỀ KỸ THUẬT CÔNG NGHỆ",
    "MINISTRY OF EDUCATION AND TRAINING",
    "TECHNICAL AND TECHNOLOGICAL VOCATIONAL COLLEGE",
    "THỜI SỰ HÀ NỘI",
    "HIỆU TRƯỞNG",
    "GIÁM ĐỐC",
    "CÔNG TY CỔ PHẦN",
    "ỦY BAN NHÂN DÂN",
    "HỘI ĐỒNG NHÂN DÂN"
]

def get_rotate_crop_image(img, points):
    pts = np.array(points, dtype=np.float32)
    assert len(pts) == 4, "shape of points must be 4*2"
    img_crop_width = int(max(
        np.linalg.norm(pts[0] - pts[1]),
        np.linalg.norm(pts[2] - pts[3])))
    img_crop_height = int(max(
        np.linalg.norm(pts[0] - pts[3]),
        np.linalg.norm(pts[1] - pts[2])))
    pts_std = np.float32([[0, 0], [img_crop_width, 0],
                          [img_crop_width, img_crop_height],
                          [0, img_crop_height]])
    M = cv2.getPerspectiveTransform(pts, pts_std)
    dst_img = cv2.warpPerspective(
        img, M, (img_crop_width, img_crop_height),
        borderMode=cv2.BORDER_REPLICATE,
        flags=cv2.INTER_CUBIC)
    dst_img_height, dst_img_width = dst_img.shape[0:2]
    if dst_img_height * 1.0 / (dst_img_width + 1e-6) >= 1.5:
        dst_img = np.rot90(dst_img)
    return dst_img

def fuzzy_correct(text: str):
    if not text or len(text) < 4:
        return text, None, False, False
    
    result = process.extractOne(text.upper(), DOMAIN_DICT, scorer=fuzz.ratio)
    if result:
        matched_str, score, _ = result
        if score >= config.FUZZY_SCORE_CUTOFF:
            # Auto correct
            if text.isupper():
                return matched_str, score, True, False
            return matched_str, score, True, False
        elif score >= config.FUZZY_REVIEW_FLOOR:
            # Needs review, do not auto correct
            return text, score, False, True
    return text, None, False, False

def sort_boxes(boxes_data):
    if not boxes_data:
        return []
    
    # Calculate y_center, x_min, height for each box
    enriched = []
    for b in boxes_data:
        poly = b[0]
        y_coords = [p[1] for p in poly]
        x_coords = [p[0] for p in poly]
        y_min, y_max = min(y_coords), max(y_coords)
        x_min = min(x_coords)
        y_center = (y_min + y_max) / 2.0
        height = y_max - y_min
        enriched.append({
            'data': b,
            'y_center': y_center,
            'x_min': x_min,
            'height': height
        })
    
    # Sort primarily by y_center
    enriched.sort(key=lambda item: item['y_center'])
    
    # Group by row
    rows = []
    current_row = [enriched[0]]
    for item in enriched[1:]:
        avg_y = sum(x['y_center'] for x in current_row) / len(current_row)
        # If within 50% of the box height, consider same row
        if abs(item['y_center'] - avg_y) < (item['height'] * 0.5):
            current_row.append(item)
        else:
            rows.append(current_row)
            current_row = [item]
    if current_row:
        rows.append(current_row)
    
    # Sort by x within each row
    sorted_boxes = []
    for row in rows:
        row.sort(key=lambda item: item['x_min'])
        for item in row:
            sorted_boxes.append(item['data'])
            
    return sorted_boxes

class OCRRequest(BaseModel):
    image_url: str

class BoxResult(BaseModel):
    bbox: List[List[int]]
    region: str
    det_score: float
    ppocr_text: Optional[str] = None
    ppocr_conf: Optional[float] = None
    vietocr_text: Optional[str] = None
    vietocr_conf: Optional[float] = None
    raw_text: str
    corrected_text: str
    was_corrected: bool
    fuzzy_score: Optional[float] = None
    needs_review: bool

class OCRResponse(BaseModel):
    success: bool
    boxes: List[BoxResult]
    extracted_text: str
    latency_ms: Dict[str, float]
    error: Optional[str] = None

ocr_semaphore = asyncio.Semaphore(config.MAX_CONCURRENT_OCR)

@app.post("/ocr", response_model=OCRResponse)
async def process_image(request: OCRRequest):
    async with ocr_semaphore:
        latencies = {}
        t_start = time.time()
        try:
            headers = {'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'}
            # Await blocking IO
            response = await asyncio.to_thread(requests.get, request.image_url, headers=headers, timeout=10)
            response.raise_for_status()
            
            image_bytes = np.frombuffer(response.content, np.uint8)
            img = cv2.imdecode(image_bytes, cv2.IMREAD_COLOR)
            if img is None:
                raise ValueError("Cannot decode the image.")
                
            t_fetch = time.time()
            latencies["fetch"] = round((t_fetch - t_start) * 1000, 2)
            img_height = img.shape[0]

            # Run PaddleOCR
            results = await asyncio.to_thread(ocr.predict, img)
            t_det = time.time()
            latencies["ppocr_det_rec"] = round((t_det - t_fetch) * 1000, 2)

            box_results = []
            extracted_text = []
            
            t_vietocr_total = 0

            if results:
                for result in results:
                    dt_polys = result.get("dt_polys", [])
                    rec_texts = result.get("rec_texts", [])
                    rec_scores = result.get("rec_scores", [])
                    
                    if not dt_polys:
                        # Fallback if no polys but text returned
                        continue
                        
                    # Zip data together
                    zipped_data = []
                    for i, box in enumerate(dt_polys):
                        t = rec_texts[i] if i < len(rec_texts) else None
                        s = rec_scores[i] if (rec_scores and i < len(rec_scores)) else None
                        zipped_data.append((box, t, s))
                        
                    # Sort boxes correctly
                    sorted_data = sort_boxes(zipped_data)
                    
                    for box, pp_text, pp_score in sorted_data:
                        try:
                            # Region heuristic
                            y_coords = [p[1] for p in box]
                            y_center = sum(y_coords) / len(y_coords)
                            region = "chyron" if y_center > (img_height * config.CHYRON_Y_RATIO) else "banner"
                            
                            v_text = None
                            v_score = None
                            raw_text = ""
                            
                            if config.RECOGNITION_BACKEND in ["vietocr", "both"]:
                                warped = get_rotate_crop_image(img, box)
                                warped_pil = Image.fromarray(cv2.cvtColor(warped, cv2.COLOR_BGR2RGB))
                                
                                t_v_start = time.time()
                                v_res = await asyncio.to_thread(vietocr_detector.predict, warped_pil, return_prob=True)
                                t_vietocr_total += (time.time() - t_v_start)
                                
                                # vietocr predict with return_prob=True returns (text, prob)
                                if isinstance(v_res, tuple) and len(v_res) == 2:
                                    v_text, v_score = v_res
                                else:
                                    v_text = v_res
                                    v_score = None
                            
                            # Determine raw text based on config
                            if config.RECOGNITION_BACKEND == "ppocr":
                                raw_text = pp_text or ""
                            elif config.RECOGNITION_BACKEND == "vietocr":
                                raw_text = v_text or ""
                            else: # both
                                raw_text = v_text or pp_text or ""
                                
                            raw_text = raw_text.strip()
                            
                            corrected_text = raw_text
                            was_corrected = False
                            fuzzy_score = None
                            needs_review = False
                            
                            if config.ENABLE_DICT_CORRECTION and region == "banner":
                                c_text, f_score, w_corr, n_rev = fuzzy_correct(raw_text)
                                corrected_text = c_text
                                fuzzy_score = f_score
                                was_corrected = w_corr
                                needs_review = n_rev
                                
                            extracted_text.append(corrected_text)
                            
                            box_results.append(BoxResult(
                                bbox=[[int(pt[0]), int(pt[1])] for pt in box],
                                region=region,
                                det_score=0.0, # PaddleOCR dt_scores not directly exposed in result dict usually
                                ppocr_text=pp_text,
                                ppocr_conf=float(pp_score) if pp_score is not None else None,
                                vietocr_text=v_text,
                                vietocr_conf=float(v_score) if v_score is not None else None,
                                raw_text=raw_text,
                                corrected_text=corrected_text,
                                was_corrected=was_corrected,
                                fuzzy_score=fuzzy_score,
                                needs_review=needs_review
                            ))
                        except Exception as box_err:
                            print(f"Error processing a text box: {box_err}")

            latencies["vietocr_rec"] = round(t_vietocr_total * 1000, 2)
            latencies["total"] = round((time.time() - t_start) * 1000, 2)
            
            full_text = " ".join(extracted_text)
            return OCRResponse(success=True, boxes=box_results, extracted_text=full_text, latency_ms=latencies)

        except Exception as e:
            print(f"Error processing {request.image_url}: {e}")
            return OCRResponse(success=False, boxes=[], extracted_text="", latency_ms=latencies, error=str(e))

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8000)

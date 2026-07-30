import os
import io
import requests
import numpy as np
import cv2
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel
from paddleocr import PaddleOCR
from PIL import Image

app = FastAPI(title="Image OCR Service")

# Initialize PaddleOCR
# Using CPU by default for stability on older graphics cards (like GTX 750)
# lang='vi' to support Vietnamese
print("Initializing PaddleOCR (CPU mode)...")
# Note: PaddleOCR 3.x does NOT accept device='cpu' in constructor
# enable_mkldnn=False fixes the (Unimplemented) ConvertPirAttribute2RuntimeAttribute error on Windows
ocr = PaddleOCR(use_textline_orientation=True, lang='vi', enable_mkldnn=False)

class OCRRequest(BaseModel):
    image_url: str

class OCRResponse(BaseModel):
    success: bool
    extracted_text: str
    error: str = None

@app.post("/ocr", response_model=OCRResponse)
async def process_image(request: OCRRequest):
    try:
        # Download image
        headers = {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
        }
        response = requests.get(request.image_url, headers=headers, timeout=10)
        response.raise_for_status()
        
        # Read image using OpenCV
        image_bytes = np.frombuffer(response.content, np.uint8)
        img = cv2.imdecode(image_bytes, cv2.IMREAD_COLOR)
        
        if img is None:
            raise ValueError("Cannot decode the image.")

        # Run OCR using PaddleOCR 3.x API
        # predict() returns a list of result dicts (one per image)
        results = ocr.predict(img)

        # Extract text: each result dict has key 'rec_texts' (list of strings)
        extracted_text = []
        if results:
            for result in results:
                rec_texts = result.get("rec_texts", [])
                extracted_text.extend(rec_texts)
                
        full_text = " ".join(extracted_text)
        
        return OCRResponse(success=True, extracted_text=full_text)

    except Exception as e:
        print(f"Error processing {request.image_url}: {e}")
        return OCRResponse(success=False, extracted_text="", error=str(e))

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8000)

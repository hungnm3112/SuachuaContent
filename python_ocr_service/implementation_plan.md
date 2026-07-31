# Kế Hoạch Nâng Cấp Pipeline OCR Chyron Tiếng Việt — v2

**Đã đối chiếu với `main.py` thực tế.** Bản v1 giả định sai về hiện trạng codebase; bản này sửa lại.

**Phần cứng:** Intel i5-4460 (4 nhân, Haswell, AVX2, **không** bf16/AVX-512), 16GB RAM, GTX 750 không dùng.
**Bài toán:** Chyron / lower-third / ticker tin tức tiếng Việt — tên người, chức danh, tên cơ quan.

---

## 0. Hiện trạng thực tế (đọc từ `main.py`)

| Hạng mục | Trạng thái | Ghi chú |
|---|---|---|
| PP-OCR detection | ✅ Đã có | `text_det_thresh=0.2`, `unclip_ratio=1.8` — tuning high-recall |
| VietOCR recognition | ✅ **Đã tích hợp rồi** | `vgg_transformer`, CPU |
| Crop + warp phối cảnh | ✅ Đã có | `get_rotate_crop_image()` — code chuẩn, giữ nguyên |
| Phân vùng chyron/banner | ✅ Đã có (heuristic) | `y_center > img_height * 0.66` |
| Fuzzy correction | ✅ Đã có | `score_cutoff=75`, từ điển 10 mục |
| Feature flag / config | ❌ Không có | Hardcode toàn bộ |
| Eval harness | ❌ Không có | Chỉ có `test_ocr.py` |
| Confidence score | ❌ **Bị tắt** | `return_prob=False` |
| Structured output | ❌ Không có | Trả về một chuỗi phẳng `" ".join(...)` |
| Frame dedup | ❌ Không có | — |

**Kết luận về phạm vi:** Giai đoạn 2 của bản v1 (tích hợp VietOCR) về cơ bản **đã xong**. Việc còn lại là *refactor, đo lường và sửa lỗi*, không phải xây mới. Trọng tâm plan dịch chuyển tương ứng.

---

## 0.1 Đính chính quan trọng: baseline KHÔNG bị mất

Nhận định "`main.py` đã bị ghi đè hoàn toàn sang VietOCR nên mất khả năng chạy baseline" là **không đúng**, và đây là tin tốt.

Dòng `results = ocr.predict(img)` gọi **toàn bộ pipeline PP-OCR, bao gồm cả recognition**. Kết quả nhận dạng của PP-OCR nằm sẵn trong `result["rec_texts"]` — nhưng code chỉ lấy `dt_polys` rồi **vứt `rec_texts` đi** (trừ nhánh fallback khi không có box).

Hai hệ quả:

1. **Baseline đang được tính sẵn mỗi frame và bị ném vào thùng rác.** Chỉ cần thu lại `rec_texts` + `rec_scores` là có ngay baseline PP-OCR, không cần dựng lại đường chạy cũ.
2. **Đây là thiết kế eval tốt hơn hẳn.** Thay vì so hai pipeline riêng biệt, ta có **paired comparison trên cùng một tập box detection**: cùng ảnh, cùng box, hai recognizer. Loại bỏ hoàn toàn nhiễu do detection khác nhau, nên với cùng 200 frame, kết luận thống kê mạnh hơn nhiều.

→ Giai đoạn 0 sẽ khai thác điều này thay vì khôi phục luồng cũ.

---

## 0.2 Danh sách lỗi phát hiện trong `main.py`

Xử lý theo thứ tự ưu tiên. Các mục 🔴 là blocker cho eval hoặc cho production.

### 🔴 B1 — Lãng phí compute: PP-OCR chạy recognition rồi vứt kết quả

`ocr.predict(img)` chạy cả det + rec. Sau Giai đoạn 0 (khi đã thu baseline xong), chuyển sang detection-only:

```python
from paddleocr import TextDetection
detector = TextDetection(model_name="PP-OCRv5_server_det")
# trả về dt_polys + dt_scores, không tốn compute cho rec
```

Đây có thể là phần đáng kể trong latency hiện tại. **Nhưng đừng làm ngay** — trong Giai đoạn 0 ta cần `rec_texts` để lấy baseline. Đổi ở Giai đoạn 2.

### 🔴 B2 — Blocking I/O trong async endpoint

```python
async def process_image(...):
    response = requests.get(...)      # blocking
    text = vietocr_detector.predict(...)  # CPU-bound, blocking
```

Hàm khai báo `async` nhưng bên trong toàn blocking call → **chặn event loop**. Chỉ cần 2 request đồng thời là cả server đứng. Sửa:

- Đổi thành `def` thường (FastAPI tự đẩy vào threadpool), **hoặc**
- Giữ `async` + `run_in_threadpool`, **và**
- Thêm `asyncio.Semaphore(1)` hoặc hàng đợi giới hạn — 4 nhân CPU đang bị model ăn hết, cho chạy song song chỉ làm thrashing chứ không tăng throughput.

### 🔴 B3 — Output phẳng, không thể đo được cấp trường

`" ".join(extracted_text)` làm mất bbox, mất confidence, mất phân biệt chyron/banner, mất thứ tự cấu trúc. **Không có eval harness nào đo được FEM (Field Exact Match) từ output này.** Đây là blocker cứng cho Giai đoạn 0.

### 🔴 B4 — Confidence bị tắt

`return_prob=False` ở cả hai nhánh. Giai đoạn 3 (escalation trigger) **bắt buộc** cần confidence per-line. Bật `return_prob=True` và đưa vào output.

### 🟠 B5 — Logic fuzzy mâu thuẫn với chính comment của nó

```python
# Chyron text (names) shouldn't be heavily corrected...
if not is_chyron or len(text) < 30:
    text = fuzzy_correct(text)
```

Comment nói "không nên sửa mạnh tên người trong chyron", nhưng điều kiện `len(text) < 30` khiến **đúng tên người lại bị đưa vào sửa** (tên người hầu như luôn dưới 30 ký tự). Logic đang làm ngược lại ý định.

### 🟠 B6 — Ngưỡng fuzzy 75 là quá thấp và nguy hiểm

- Comment ghi `score_cutoff=80`, code là `75` — lệch nhau.
- Từ điển chỉ có **10 mục**, toàn tên tổ chức/chức danh, **không có tên người nào**. Với `fuzz.ratio` ở ngưỡng 75, chuỗi bất kỳ sẽ bị ép vào 1 trong 10 mục đó.
- Ví dụ hỏng thực tế: `"GIÁM ĐỐC SỞ"` → snap về `"GIÁM ĐỐC"`, mất thông tin. Text rác từ box false-positive → snap về một cơ quan nhà nước có thật.
- Nhánh `return matched_str` cuối cùng trả về bản ALL CAPS bất kể input, không nhất quán.
- `matched_str.title()` cho ra `"Bộ Giáo Dục Và Đào Tạo"` — sai quy tắc viết hoa tiếng Việt.

### 🟠 B7 — `text_det_thresh=0.2` tạo dây chuyền rủi ro

Ngưỡng rất thấp → nhiều box false-positive → mỗi box tốn một lần VietOCR inference (chậm) → sinh text rác → text rác đi qua `fuzzy_correct` ở ngưỡng 75 → **bịa ra tên cơ quan nhà nước từ nhiễu**. Cần đo lại: high-recall có thực sự đáng không, hay đang đánh đổi cả tốc độ lẫn độ chính xác.

### 🟡 B8 — Sắp xếp box sai thứ tự đọc

`sorted(dt_polys, key=lambda p: p[0][1])` sắp xếp thuần theo y của đỉnh trái-trên. Với chyron có phần tử nằm cạnh nhau (logo, giờ, tên, chức danh), thứ tự đọc sẽ loạn. Cần: gom box thành dòng theo mức chồng lấn y, rồi sắp theo x trong từng dòng.

### 🟡 B9 — `beamsearch` gần như chắc chắn không hoạt động

```python
try:
    text = vietocr_detector.predict(warped_pil, return_prob=False, beamsearch=True)
except TypeError:
    text = vietocr_detector.predict(warped_pil, return_prob=False)
```

VietOCR cấu hình beamsearch qua `config['predictor']['beamsearch']`, không phải kwarg của `predict()`. Nhánh `except` gần như luôn được dùng. Kết quả: bạn tưởng đang chạy beamsearch nhưng không. **Điều này thực ra tốt cho tốc độ** — beamsearch trên CPU rất chậm. Hãy dọn code này và quyết định tường minh trong config.

### 🟡 B10 — `enable_mkldnn=False` trên CPU Intel

MKL-DNN/oneDNN thường tăng tốc PP-OCR đáng kể trên Haswell. Nếu tắt vì từng gặp crash thì ghi lại lý do; nếu tắt theo quán tính thì bật lại và đo.

### 🟡 B11 — `vgg_transformer` là bản nặng của VietOCR

Cân nhắc benchmark với `vgg_seq2seq` (nhẹ hơn nhiều) trên eval set. Nếu FEM chênh không đáng kể, đây là món hời lớn về latency trên i5-4460.

---

## 1. Nguyên tắc

1. Đo trước, sửa sau.
2. Mỗi giai đoạn là một cổng (gate) có tiêu chí bằng số. Không đạt thì dừng.
3. Mỗi thay đổi nằm sau feature flag, rollback trong 1 phút.
4. Giai đoạn rủi ro cao xếp cuối. **Có thể sau Giai đoạn 2 đã đủ tốt và không cần VLM** — đó là kết quả tốt.
5. Không xoá đường chạy cũ.

---

## Giai đoạn 0 — Refactor nền tảng + Eval harness

Chia hai phần. **0A phải xong trước 0B**, vì output hiện tại không đo được.

### 0A — Refactor `main.py` để đo được

Đây là công việc bản v1 thiếu hẳn. Không thêm tính năng nào, chỉ mở đường cho việc đo.

**0A.1 — Tạo `config.py`**

```python
import os

RECOGNITION_BACKEND   = os.getenv("RECOGNITION_BACKEND", "vietocr")  # "ppocr" | "vietocr" | "both"
ENABLE_DICT_CORRECTION = os.getenv("ENABLE_DICT_CORRECTION", "true").lower() == "true"
FUZZY_SCORE_CUTOFF     = int(os.getenv("FUZZY_SCORE_CUTOFF", "90"))
FUZZY_REVIEW_FLOOR     = int(os.getenv("FUZZY_REVIEW_FLOOR", "70"))
ENABLE_FRAME_DEDUP     = os.getenv("ENABLE_FRAME_DEDUP", "false").lower() == "true"
ENABLE_VLM_FALLBACK    = os.getenv("ENABLE_VLM_FALLBACK", "false").lower() == "true"
VLM_TIMEOUT_SEC        = int(os.getenv("VLM_TIMEOUT_SEC", "8"))
CHYRON_Y_RATIO         = float(os.getenv("CHYRON_Y_RATIO", "0.66"))
DET_THRESH             = float(os.getenv("DET_THRESH", "0.2"))
VIETOCR_MODEL          = os.getenv("VIETOCR_MODEL", "vgg_transformer")
MAX_CONCURRENT_OCR     = int(os.getenv("MAX_CONCURRENT_OCR", "1"))
```

Mọi hằng số hardcode trong `main.py` chuyển hết sang đây. `CHYRON_Y_RATIO` và `DET_THRESH` phải cấu hình được vì Giai đoạn 1 và B7 sẽ cần hiệu chỉnh chúng.

**0A.2 — Chế độ `RECOGNITION_BACKEND="both"`**

Chế độ đặc biệt phục vụ eval: giữ nguyên `ocr.predict(img)` (chạy cả rec), rồi với mỗi box trả về **cả hai** kết quả — PP-OCR và VietOCR — kèm confidence của cả hai. Đây là cách lấy paired comparison nói ở mục 0.1.

**0A.3 — Structured output (sửa B3)**

```python
class BoxResult(BaseModel):
    bbox: list[list[int]]
    region: str                 # "chyron" | "banner"
    det_score: float
    ppocr_text: str | None
    ppocr_conf: float | None
    vietocr_text: str | None
    vietocr_conf: float | None
    raw_text: str               # text của backend đang bật
    corrected_text: str
    was_corrected: bool
    fuzzy_score: float | None
    needs_review: bool

class OCRResponse(BaseModel):
    success: bool
    boxes: list[BoxResult]
    extracted_text: str         # giữ lại để tương thích ngược
    latency_ms: dict            # {"fetch":.., "det":.., "rec":.., "total":..}
    error: str | None = None
```

Giữ `extracted_text` để consumer hiện tại không gãy.

**0A.4 — Bật confidence (sửa B4):** `return_prob=True` ở cả hai recognizer.

**0A.5 — Sửa concurrency (sửa B2):** Bỏ `async` hoặc giữ `async` tuỳ ý, nhưng **bắt buộc** phải có một `asyncio.Semaphore(1)` (hoặc tương đương mức ứng dụng) bao ngoài quá trình gọi model. Lý do: OpenCV/ONNX/PaddleOCR đều có sẵn đa luồng nội bộ. Nếu FastAPI cho phép hàng chục request chạy song song, việc hàng trăm luồng OS tranh chấp 4 nhân CPU vật lý sẽ gây ra "CPU Thrashing", làm hệ thống sập nhanh hơn cả dùng `async` chặn vòng lặp.

**0A.6 — Dọn `beamsearch` (sửa B9):** bỏ khối try/except TypeError, cấu hình tường minh qua `config['predictor']['beamsearch']`.

**0A.7 — Sắp xếp thứ tự đọc (sửa B8):** gom dòng theo chồng lấn y, sắp x trong dòng.

### 0B — Eval harness

**Code mới hoàn toàn, nằm trong `eval/`, độc lập với API service.** Không import `main.py`; gọi qua HTTP hoặc import module inference đã tách riêng.

**0B.1 — Eval set: tối thiểu 200 frame**, phân tầng mỗi nhóm ~40:
`clean` / `busy_bg` / `low_contrast` / `motion` / `ticker`.
Ưu tiên frame có tên người và chức danh thật.

**0B.2 — Ground truth** `eval/groundtruth.jsonl`:

```json
{
  "frame_id": "20260715_vtv1_00432",
  "image_path": "eval/frames/20260715_vtv1_00432.png",
  "difficulty": "busy_bg",
  "regions": {
    "chyron": [
      {"field": "name",  "text": "Nguyễn Văn Thắng"},
      {"field": "title", "text": "Bộ trưởng Bộ Tài chính"}
    ]
  }
}
```

**0B.3 — Chuẩn hoá Unicode (`eval/normalize.py`, có unit test)**

Áp dụng cho **cả ground truth lẫn mọi output** trước khi so sánh. Bỏ qua bước này sẽ tạo tỷ lệ lỗi giả và bạn sẽ đi sửa vấn đề không tồn tại:

1. `unicodedata.normalize("NFC", s)` — thống nhất ký tự dựng sẵn vs. tổ hợp. `"ế"` có thể là 1 codepoint hoặc `e` + 2 dấu tổ hợp.
2. Chuẩn hoá vị trí dấu thanh cũ/mới: `hoà`↔`hòa`, `thuý`↔`thúy`. Chọn kiểu mới (`hòa`, `thúy`), ép cả hai phía.
3. Gộp khoảng trắng, trim.
4. **Không** lowercase ở chỉ số chính — viết hoa tên riêng là thông tin có nghĩa.

**0B.4 — Bộ chỉ số** (`eval/metrics.py`, `eval/run_eval.py`)

| Chỉ số | Định nghĩa | Vai trò |
|---|---|---|
| **FEM** | % trường (`name`, `title`) khớp tuyệt đối sau chuẩn hoá | **Chỉ số chính.** Tên đúng 95% ký tự vẫn là tên sai. |
| **DER** | `(CER_có_dấu − CER_bỏ_dấu) / CER_có_dấu` | Tách "sai chữ" khỏi "sai dấu" — hai bài toán khác nhau |
| **CER** | Levenshtein / độ dài GT | Tham khảo |
| **Latency p50/p95** | Theo từng chặng (`fetch`/`det`/`rec`) | Nhờ 0A.3 giờ đo được từng chặng |
| **Hallucination count** | Output trôi chảy nhưng khác GT hoàn toàn | Có nghĩa từ GĐ3 |
| **False-positive box rate** | % box detection không chứa chữ thật | Định lượng tác hại của B7 |

Xuất kết quả **theo từng nhóm difficulty**, không chỉ tổng.

### Cổng G0

- [ ] `config.py` tồn tại; `RECOGNITION_BACKEND=ppocr` và `ENABLE_DICT_CORRECTION=false` **chạy được ngay**
- [ ] Response có structured output cấp box, có confidence cả hai engine
- [ ] Endpoint không còn chặn event loop (test 5 request đồng thời)
- [ ] Chạy `run_eval.py` với `--backend both` → **bảng so sánh trực tiếp PP-OCR vs VietOCR trên cùng bộ box**
- [ ] Chạy 2 lần, chênh lệch < 0.5%
- [ ] Trả lời được: hệ thống đang hỏng vì **chữ** hay vì **dấu**, và ở nhóm difficulty nào

---

## Giai đoạn 1 — Frame Dedup

### 1.1 Tận dụng heuristic sẵn có

`main.py` đã có `is_chyron = y_center > img_height * 0.66`. Dùng lại trực tiếp, nhưng **phải kiểm chứng trước**:

- Chạy trên eval set, đo tỷ lệ phân loại chyron/banner đúng.
- Hiện heuristic chỉ chia **hai** vùng. Dedup cần **ba**: `banner` / `chyron` (tĩnh) / `ticker` (chạy chữ). Ticker thường nằm ở dải dưới cùng — cần thêm một ngưỡng thứ hai, ví dụ `y > 0.88` là ticker.
- Đưa cả hai ngưỡng vào `config.py`, hiệu chỉnh bằng số chứ không đoán.

### 1.2 Thiết kế

```
Frame vào
  → crop vùng chyron theo CHYRON_Y_RATIO (dùng lại code crop có sẵn)
  → xám, resize 32×32 → dHash 64-bit
  → so với ring buffer N hash gần nhất bằng Hamming distance
  → Hamming ≤ THRESHOLD → trả cache, bỏ qua OCR
  → ngược lại → chạy OCR, đẩy (hash, kết quả) vào buffer
```

**Chi tiết bắt buộc:**

- **Hamming có ngưỡng, không so bằng.** Nhiễu nén video làm lệch vài bit. Khởi điểm `THRESHOLD=4`, hiệu chỉnh trên eval set.
- **Ring buffer N=8, không phải chỉ frame trước.** Chyron hay nhấp nháy, có animation vào/ra, hoặc luân phiên tên ↔ chức danh.
- **TTL 30 giây** cho cache entry.
- **Loại ticker khỏi dedup.** Chữ chạy liên tục → hash không bao giờ trùng; ngưỡng lỏng còn gây match nhầm.

### Cổng G1

- [ ] Cache hit rate vùng chyron ≥ 70% trên video thật
- [ ] FEM không giảm quá 0.5% so với G0
- [ ] Zero false-positive match (kiểm tra thủ công các cặp bị coi là trùng)
- [ ] Heuristic 3 vùng đã được kiểm chứng bằng số, không phải phỏng đoán

---

## Giai đoạn 2 — Cô lập, tối ưu và hiệu chỉnh recognition

**Đổi tên từ v1.** Không còn là "tích hợp VietOCR" (đã xong) mà là dọn dẹp và tối ưu.

### 2.1 Chuyển sang detection-only (sửa B1)

Sau khi G0 đã thu xong baseline, đổi `PaddleOCR(...)` → `TextDetection(...)`. Đo lại latency: đây có thể là mức giảm lớn nhất trong toàn plan mà không đánh đổi gì.

> Giữ một flag để quay lại chế độ `both` khi cần chạy eval.

### 2.2 Các thí nghiệm cần chạy (mỗi cái một dòng trong bảng kết quả)

| Thí nghiệm | Biến | Kỳ vọng |
|---|---|---|
| E1 | `vgg_transformer` vs `vgg_seq2seq` (B11) | Nếu FEM chênh < 2đ → lấy bản nhẹ, giảm mạnh latency |
| E2 | `enable_mkldnn` True vs False (B10) | Tăng tốc detection |
| E3 | `DET_THRESH` 0.2 vs 0.3 vs 0.4 (B7) | Ít box rác hơn → nhanh hơn **và** ít hallucination hơn |
| E4 | Batch nhiều line-crop trong một lần VietOCR inference | Tận dụng 4 nhân |
| E5 | Detection-only vs pipeline đầy đủ | Xác nhận mức giảm latency của 2.1 |

Chạy từng cái độc lập trên eval set, ghi vào `eval/results/`.

### Cổng G2

- [ ] Latency p95 giảm **≥ 30%** so với G0 (kỳ vọng chủ yếu từ B1 + E1 + E3)
- [ ] FEM **không giảm**
- [ ] Đã chọn được cấu hình tối ưu, ghi vào `config.py` làm mặc định
- [ ] False-positive box rate giảm

> **Điểm quyết định:** sau G2 đối chiếu FEM với yêu cầu nghiệp vụ. **Nếu đã đạt, DỪNG.** Giai đoạn 3 thêm một service, một model, một class lỗi mới (hallucination) và vài giây latency vào con CPU 2014.

---

## Giai đoạn 3 — Sửa và siết fuzzy correction

**Nâng lên trước VLM** (v1 xếp cuối). Lý do: đây là chỗ đang **chủ động sinh lỗi nghiêm trọng** ngay lúc này, và sửa nó rẻ hơn nhiều so với dựng VLM.

### 3.1 Sửa các lỗi đã liệt kê

- **B6 — nâng ngưỡng:** `score_cutoff` 75 → **90**. Vùng 70–90 → **không sửa**, trả nguyên trạng, gắn cờ `needs_review=True`.
- **B5 — sửa logic mâu thuẫn:** bỏ điều kiện `len(text) < 30`. Ý định đúng là *tên người không được auto-correct*, nên điều kiện phải dựa vào loại trường, không dựa vào độ dài. Đề xuất: chỉ áp dụng fuzzy cho box được phân loại là chức danh/cơ quan; tên người chỉ gắn cờ, không sửa.
- **Nhất quán case:** bỏ nhánh `return matched_str` trần; nếu không khớp `isupper`/`istitle` thì giữ nguyên format gốc.
- **Bỏ `.title()`** — sai quy tắc viết hoa tiếng Việt. Lưu sẵn dạng hiển thị đúng trong từ điển.

### 3.2 Audit log bắt buộc

Mọi lần correction ghi `(frame_id, bbox, input, output, score, engine_nguồn, timestamp)`. Không có log thì không debug và không kiểm chứng được.

### 3.3 Định lượng module này

Chạy `run_eval.py` với `ENABLE_DICT_CORRECTION` bật/tắt. **Rất có thể sau Giai đoạn 2 nó không còn giúp gì mà chỉ gây hại.** Nếu số liệu cho thấy vậy, tắt hẳn là quyết định đúng.

### 3.4 Mở rộng từ điển (nếu giữ lại)

10 mục là quá ít để có ích, nhưng đủ để gây hại. Nếu giữ, cần mở rộng đáng kể và **tách hai từ điển riêng**: từ điển cơ quan/chức danh (được auto-correct) và danh sách tên người (chỉ dùng để verify, **không bao giờ auto-correct**).

*Lưu ý hiệu suất:* Nếu danh sách cơ quan được mở rộng lên hàng nghìn mục, việc gọi `process.extractOne` cho mỗi box sẽ trở thành cổ chai (bottleneck). Bắt buộc phải chuyển sang dùng `rapidfuzz.process.cdist` (so sánh ma trận) hoặc cache lại kết quả fuzzy cho các chuỗi thường gặp.

### Cổng G3

- [ ] Số lần correction sai (kiểm tra thủ công trên audit log, 200 frame) = 0
- [ ] FEM không giảm; nếu module không tăng FEM → tắt
- [ ] Response phân biệt rõ `raw_text` / `corrected_text` / `needs_review`

---

## Giai đoạn 4 — VLM fallback (PaddleOCR-VL-1.6 qua llama.cpp)

**Chỉ làm nếu G2 + G3 vẫn còn khoảng trống thật sự.**

### 4.1 Setup

- Model: `PaddlePaddle/PaddleOCR-VL-1.6-GGUF` (repo GGUF chính thức).
- **Hai file:** model chính + `mmproj` (vision encoder) qua `--mmproj`. Con số "300MB" chỉ là language model; `mmproj` lớn hơn và **chính nó mới tốn thời gian nhất mỗi ảnh trên CPU**.
- `llama-server -t 4 --temp 0`. **Pin build cụ thể** — hiện có issue mở về eval bug với VL 1.6, đừng bám master.
- `llama-cli` chạy được nhưng `llama-server` lỗi → truyền `--chat-template-file`.
- Knob `clip.vision.image_max_pixels` trong metadata mmproj (mặc định 1003520): vì chỉ đẩy crop nhỏ, **giảm** giá trị này để tăng tốc.

### 4.2 Prompt

Dùng **đúng** `OCR:`. Đây là model OCR chuyên biệt, không phải VLM chat — chỉ dẫn tuỳ chỉnh kiểu "hãy đọc chính xác tiếng Việt có dấu" làm kết quả **tệ đi**. Không có chỗ cho prompt engineering.

### 4.3 Trigger escalation

Confidence đơn thuần là tín hiệu sai. Lỗi dấu tiếng Việt thường **confidently wrong** — engine chắc chắn 0.97 rằng đó là `Thang` thay vì `Thắng`.

```
escalate = (vietocr_conf < CONF_THRESHOLD)
        OR (needs_review == True từ Giai đoạn 3, tức fuzzy score rơi vào 70–90)
        OR (text chứa từ không có trong từ điển tiếng Việt và không giống tên riêng hợp lệ)
```

Cờ `needs_review` từ Giai đoạn 3 chính là tín hiệu escalation tốt nhất — đây là lý do Giai đoạn 3 phải đứng trước.

### 4.4 Escalate cái gì — điểm thiết kế then chốt

**Đẩy cả khối chyron (multi-line), KHÔNG phải box dòng đơn lẻ.**

Lý do chọn VLM là đọc theo ngữ cảnh. Cắt ra một dòng rồi mới đưa cho nó là vứt bỏ đúng cái ngữ cảnh đó — VLM nhìn crop `Nguyẽn Vàn Tháng` không có thêm gì so với VietOCR. Nó cần thấy dòng chức danh bên dưới và tên cơ quan bên cạnh mới suy được tên đúng.

Cụ thể: gom các box có `region == "chyron"`, lấy bounding box hợp nhất, nới ra ~10%, crop **một lần** rồi đẩy sang VLM.

### 4.5 Guard bắt buộc

Lặp vô tận là failure mode có thật của model này, xảy ra cả ở bản F16 (không phải lỗi quantization): với layout lặp lại, model chạy loạn lặp một dòng. Ticker tin tức đúng loại nội dung dễ kích hoạt.

| Guard | Cấu hình |
|---|---|
| `repeat_penalty` | **1.3** (mặc định 1.15 không đủ) |
| DRY sampling | `--dry-multiplier 0.8` |
| `max_tokens` | Cap cứng, ví dụ 128 |
| Runaway detection | Phát hiện n-gram lặp → huỷ, đánh dấu, dùng output VietOCR |
| **Hard timeout** | `VLM_TIMEOUT_SEC=8` → trả kết quả VietOCR. Không có cái này, một request hỏng treo cả API |
| **Fast-fail (Từ chối sớm)** | `if queue.qsize() > MAX_VLM_QUEUE: return vietocr_result`. Không bắt request mới xếp hàng chờ 30 giây chỉ để dính timeout nếu VLM đang nghẽn. |
| Circuit breaker | ≥5 lỗi/timeout liên tiếp → tự tắt nhánh VLM 5 phút, log cảnh báo |

### Cổng G4

- [ ] FEM tăng thêm ≥ 3 điểm phần trăm so với G3
- [ ] **Hallucination count không tăng** — tiêu chí loại trừ. VLM sai theo kiểu trôi chảy và hợp lý, nguy hiểm hơn OCR cổ điển sai ra ký tự rác
- [ ] Latency p95 ≤ 3 giây
- [ ] Tỷ lệ escalate ≤ 15% số box
- [ ] Zero runaway output lọt ra ngoài trong 1.000 frame

---

## 5. Thứ tự và đánh giá

| GĐ | Hạng mục | Rủi ro | Giá trị | Tiên quyết |
|---|---|---|---|---|
| 0A | Refactor: config, structured output, concurrency | Thấp | Blocker — không có thì không đo được gì | — |
| 0B | Eval harness + paired baseline | Thấp | Blocker | 0A |
| 1 | Frame dedup | Thấp | Cao | G0 |
| 2 | Detection-only + tối ưu recognition | Thấp–TB | **Cao** — giảm latency lớn, gần như không đánh đổi | G1 |
| 3 | Sửa fuzzy correction | Thấp | **Cao** — đang chủ động sinh lỗi nghiêm trọng | G2 |
| 4 | VLM fallback | **Cao** | Không chắc — có thể không cần | G3 + còn khoảng trống |

**Đường thoát hợp lệ:** G0 → G1 → G2 → G3 rồi dừng. Nếu FEM đạt yêu cầu nghiệp vụ, bỏ Giai đoạn 4 là quyết định đúng, không phải bỏ dở.

**Thay đổi lớn nhất so với v1:** sửa fuzzy correction được đôn lên **trước** VLM. Module đó đang bịa tên cơ quan nhà nước từ text rác ở ngưỡng 75 — đó là rủi ro đang xảy ra hôm nay, không phải rủi ro giả định trong tương lai.

---

## 6. Những việc KHÔNG làm

- ❌ Không xoá `get_rotate_crop_image()`. Code warp phối cảnh hiện tại viết đúng chuẩn, và với VLM nó còn quan trọng hơn.
- ❌ Không xoá heuristic `y_center > 0.66`. Kiểm chứng và tinh chỉnh, đừng làm lại từ đầu.
- ❌ Không xoá trường `extracted_text` khỏi response — sẽ làm gãy consumer hiện có.
- ❌ Không chuyển sang detection-only trước khi thu xong baseline ở G0.
- ❌ Không dùng GOT-OCR 2.0 — chủ yếu huấn luyện cho tiếng Trung/Anh, dấu tiếng Việt sai loạn.
- ❌ Không chạy hai engine nặng song song trên 4 nhân. Cascade là **tuần tự**.
- ❌ Không viết prompt tuỳ chỉnh cho PaddleOCR-VL. Chỉ `OCR:`.
- ❌ Không tin con số nào trong plan này (70% hit rate, 30% giảm latency, ngưỡng 90) mà chưa tự đo. Đó là điểm khởi đầu để hiệu chỉnh, không phải kết quả.

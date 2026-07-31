import os

# "ppocr" | "vietocr" | "both"
RECOGNITION_BACKEND = os.getenv("RECOGNITION_BACKEND", "vietocr")

ENABLE_DICT_CORRECTION = os.getenv("ENABLE_DICT_CORRECTION", "true").lower() == "true"
FUZZY_SCORE_CUTOFF = int(os.getenv("FUZZY_SCORE_CUTOFF", "90"))
FUZZY_REVIEW_FLOOR = int(os.getenv("FUZZY_REVIEW_FLOOR", "70"))

ENABLE_FRAME_DEDUP = os.getenv("ENABLE_FRAME_DEDUP", "false").lower() == "true"
ENABLE_VLM_FALLBACK = os.getenv("ENABLE_VLM_FALLBACK", "false").lower() == "true"
VLM_TIMEOUT_SEC = int(os.getenv("VLM_TIMEOUT_SEC", "8"))

CHYRON_Y_RATIO = float(os.getenv("CHYRON_Y_RATIO", "0.66"))
DET_THRESH = float(os.getenv("DET_THRESH", "0.2"))
VIETOCR_MODEL = os.getenv("VIETOCR_MODEL", "vgg_transformer")
MAX_CONCURRENT_OCR = int(os.getenv("MAX_CONCURRENT_OCR", "1"))

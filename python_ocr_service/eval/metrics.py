from rapidfuzz.distance import Levenshtein
from .normalize import normalize_vietnamese_text, strip_accents

def calculate_cer(pred: str, gt: str) -> float:
    if not gt and not pred:
        return 0.0
    if not gt:
        return 1.0
    pred = normalize_vietnamese_text(pred)
    gt = normalize_vietnamese_text(gt)
    return Levenshtein.distance(pred, gt) / len(gt)

def calculate_der(pred: str, gt: str) -> float:
    cer_with_accents = calculate_cer(pred, gt)
    
    pred_no_accents = strip_accents(normalize_vietnamese_text(pred))
    gt_no_accents = strip_accents(normalize_vietnamese_text(gt))
    cer_no_accents = calculate_cer(pred_no_accents, gt_no_accents)
    
    if cer_with_accents == 0:
        return 0.0
    
    der = (cer_with_accents - cer_no_accents) / cer_with_accents
    return der

def calculate_fem(pred: str, gt: str) -> bool:
    pred = normalize_vietnamese_text(pred)
    gt = normalize_vietnamese_text(gt)
    return pred == gt

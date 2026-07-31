import unicodedata
import re

def normalize_vietnamese_text(text: str, keep_case: bool = True) -> str:
    """
    Chuẩn hoá Unicode tiếng Việt để so sánh chính xác trong quá trình evaluate.
    - NFC normalization
    - Chuẩn hoá dấu thanh kiểu mới (hòa, thúy)
    - Loại bỏ khoảng trắng thừa
    """
    if text is None:
        return ""
        
    # 1. NFC normalization
    text = unicodedata.normalize("NFC", text)
    
    # 2. Normalize dấu thanh kiểu cũ -> mới
    # Một số mẫu phổ biến hay bị khác biệt
    # (Thực tế cần bộ quy tắc hoàn chỉnh hơn, nhưng đây là những lỗi hay gặp nhất)
    replacements = {
        "òa": "oà", "óa": "oá", "ỏa": "oả", "õa": "oã", "ọa": "oạ",
        "òe": "oè", "óe": "oé", "ỏe": "oẻ", "õe": "oẽ", "ọe": "oẹ",
        "ùy": "uỳ", "úy": "uý", "ủy": "uỷ", "ũy": "uỹ", "ụy": "uỵ",
        "ủa": "uả", "ũa": "uã", "ụa": "uạ", "úi": "uí",
        # Đưa hết về kiểu mới (oà -> hòa, oá -> hóa, uý -> úy, ...)
        # Đợi chút, quy tắc "mới" thường là: hòa, thúy, thủy. Tức là dấu đặt ở âm chính.
        # Ở đây ta quy định 1 chuẩn duy nhất (ví dụ kiểu cũ "oà" hoặc mới "hòa" đều được, miễn là nhất quán).
        # Cách an toàn nhất là map tường minh mọi tổ hợp nguyên âm có 2 cách đặt dấu về 1 cách duy nhất.
        
        # Mẫu cũ (oà, uý,...) -> mới (hòa, úy,...)
        "oà": "òa", "oá": "óa", "oả": "ỏa", "oã": "õa", "oạ": "ọa",
        "oè": "òe", "oé": "óe", "oẻ": "ỏe", "oẽ": "õe", "oẹ": "ọe",
        "uỳ": "ùy", "uý": "úy", "uỷ": "ủy", "uỹ": "ũy", "uỵ": "ụy",
        
        # Viết hoa
        "OÀ": "ÒA", "OÁ": "ÓA", "OẢ": "ỎA", "OÃ": "ÕA", "OẠ": "ỌA",
        "OÈ": "ÒE", "OÉ": "ÓE", "OẺ": "ỎE", "OẼ": "ÕE", "OẸ": "ỌE",
        "UỲ": "ÙY", "UÝ": "ÚY", "UỶ": "ỦY", "UỸ": "ŨY", "UỴ": "ỤY"
    }
    
    for k, v in replacements.items():
        text = text.replace(k, v)
        
    # 3. Chuẩn hoá khoảng trắng
    text = re.sub(r'\s+', ' ', text).strip()
    
    if not keep_case:
        text = text.lower()
        
    return text

def strip_accents(s: str) -> str:
    """
    Loại bỏ dấu tiếng Việt để tính DER.
    """
    s = unicodedata.normalize('NFD', s)
    s = ''.join(c for c in s if unicodedata.category(c) != 'Mn')
    # Xử lý đ/Đ riêng vì nó không phải dấu (Mn)
    s = s.replace('đ', 'd').replace('Đ', 'D')
    return unicodedata.normalize('NFC', s)

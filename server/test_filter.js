const text = 'Có những ngày trôi qua rất nhanh trong guồng quay công việc: nhận máy, tư vấn, sửa chữa, bàn giao máy. Nhưng tới Chủ nhật 12/7/2026, tại Sảnh Marigold (Hà Nội), thời gian như chậm lại hơn. Chúng tôi, những con người của Sửa Chữa Laptop 24h từ khắp các cơ sở trên cả nước, cùng ngồi lại trong một đêm để nhìn về chặng đường 15 năm đã đi qua.';

const keywordsData = require('../keywords.json');
let kws = [
    ...keywordsData.group1,
    ...keywordsData.group2a,
    ...keywordsData.group2b,
    'X_NHAT'
];

function escapeRegExp(string) {
  return string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

for (const kw of kws) {
    if (kw === 'X_NHAT') {
        const regexNhat = /([a-zA-ZàáãạảăắằẳẵặâấầẩẫậèéẹẻẽêềếểễệđìíĩỉịòóõọỏôốồổỗộơớờởỡợùúũụủưứừửữựỳỵỷỹýÀÁÃẠẢĂẮẰẲẴẶÂẤẦẨẪẬÈÉẸẺẼÊỀẾỂỄỆĐÌÍĨỈỊÒÓÕỌỎÔỐỒỔỖỘƠỚỜỞỠỢÙÚŨỤỦƯỨỪỬỮỰỲỴỶỸÝ]+\s+nhất)/i;
        if (regexNhat.test(text)) console.log("MATCH X_NHAT");
    } else if (kw === 'Nhất') {
        const regexStandaloneNhat = /(?<=^|[\s.,!?;:"'\(\[\{>\-])(nhất)(?=[\s.,!?;:"'\)\]\}<\-]?|$)/i;
        if (regexStandaloneNhat.test(text)) console.log("MATCH Nhất");
    } else {
        const escapedKw = escapeRegExp(kw);
        const regex = new RegExp(`(?<=^|[\\s.,!?;:"'\\(\\[\\{>\\-])(${escapedKw})(?=[\\s.,!?;:"'\\)\\]\\}<\\-]|$)`, 'i');
        if (regex.test(text)) console.log("MATCH", kw);
    }
}

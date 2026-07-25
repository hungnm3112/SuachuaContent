const axios = require('axios');

class GeminiService {
    constructor() {
        this.apiKey = process.env.GEMINI_API_KEY;
        this.apiUrl = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent';
    }

    async rewriteHtmlBlock(htmlBlock, tuKhoa, thayThe) {
        if (!this.apiKey) {
            throw new Error("Missing GEMINI_API_KEY in .env");
        }

        const prompt = `Bạn là một chuyên gia biên tập nội dung tiếng Việt.
Dưới đây là một đoạn mã HTML trích xuất từ bài viết. 
Cơ sở tại địa chỉ cũ: "${tuKhoa}" đã chuyển sang địa chỉ mới: "${thayThe}".
Nhiệm vụ của bạn:
1. Viết lại câu văn chứa địa chỉ cũ sao cho tự nhiên nhất để thông báo sự thay đổi này (ví dụ: "Cơ sở tại A đã chuyển sang địa điểm mới tại B khang trang hơn...", hoặc viết lại câu một cách mượt mà nhất hợp ngữ cảnh).
2. TUYỆT ĐỐI giữ nguyên toàn bộ cấu trúc thẻ HTML (<div>, <p>, <br>, <strong>, v.v...).
3. CHỈ TRẢ VỀ mã HTML đã sửa. Không giải thích, không thêm format markdown (không dùng \`\`\`html).

Original HTML block:
${htmlBlock}`;

        try {
            console.log(`[GeminiService] Calling AI for Keyword: "${tuKhoa}" -> "${thayThe}"`);
            const response = await axios.post(`${this.apiUrl}?key=${this.apiKey}`, {
                contents: [{
                    parts: [{ text: prompt }]
                }],
                generationConfig: {
                    temperature: 0.3, // Low temp for precision
                    maxOutputTokens: 2000,
                }
            }, {
                headers: {
                    'Content-Type': 'application/json'
                }
            });

            if (response.data && response.data.candidates && response.data.candidates[0].content) {
                let aiText = response.data.candidates[0].content.parts[0].text;
                console.log(`[GeminiService] Raw AI Response received (Length: ${aiText.length})`);
                
                // Remove potential markdown code blocks if AI ignores instructions
                aiText = aiText.replace(/^```html/i, '').replace(/```$/, '').trim();
                console.log(`[GeminiService] Successfully rewrote HTML block.`);
                return aiText;
            } else {
                throw new Error("Invalid response from Gemini API");
            }
        } catch (error) {
            console.error('[GeminiService] Error calling Gemini API:', error.response ? JSON.stringify(error.response.data) : error.message);
            throw new Error(error.response?.data?.error?.message || error.message);
        }
    }
}

module.exports = new GeminiService();

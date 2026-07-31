const app = require('./app');
const ImageErrorModel = require('./models/ImageErrorModel');
const ImageModel = require('./models/ImageModel');
const GoogleOcrService = require('./services/GoogleOcrService');

const PORT = process.env.PORT || 3000;

// Initialize DB tables and external services
Promise.all([
    ImageErrorModel.initTable(),
    ImageModel.initTable(),
    GoogleOcrService.init()
]).then(() => {
    app.listen(PORT, () => {
        console.log(`Server running on http://localhost:${PORT}`);
    });
}).catch(err => {
    console.error("Failed to initialize database tables:", err);
});

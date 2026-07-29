const app = require('./app');
const ImageErrorModel = require('./models/ImageErrorModel');

const PORT = process.env.PORT || 3000;

// Initialize DB tables
ImageErrorModel.initTable().then(() => {
    app.listen(PORT, () => {
        console.log(`Server running on http://localhost:${PORT}`);
    });
}).catch(err => {
    console.error("Failed to initialize database tables:", err);
});

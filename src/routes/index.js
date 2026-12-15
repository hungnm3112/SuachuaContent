const express = require('express');
const ScanController = require('../controllers/ScanController');
const PreviewController = require('../controllers/PreviewController');
const ExportController = require('../controllers/ExportController');
const LiveCheckController = require('../controllers/LiveCheckController');
const AiController = require('../controllers/AiController');
const ListController = require('../controllers/ListController');
const ScanResultController = require('../controllers/ScanResultController');
const KeywordController = require('../controllers/KeywordController');

const router = express.Router();

router.get('/', ScanController.getIndex);
router.get('/api/scan-stream', ScanController.streamScan);
router.get('/api/scan-stats', ScanController.getScanStats);

router.get('/preview', PreviewController.getPreview);
router.get('/export', ExportController.getExport);

router.get('/list', ListController.getIndex);
router.get('/list/export', ListController.getExportList);
router.post('/api/image-error/toggle', express.json(), ListController.toggleImageError);
router.post('/api/image-error/auto-scan', express.json(), ListController.autoScanImage);
router.post('/api/image-error/resolve', express.json(), ListController.resolveImageError);
router.get('/api/image-error/batch-next', ListController.getNextBatchForScan);

router.get('/scan-results', ScanResultController.getIndex);

// Keyword APIs
router.get('/api/keywords/all', KeywordController.getAllKeywords);
router.post('/api/keywords/save', express.json(), KeywordController.saveKeywords);
router.get('/api/keywords/stats', KeywordController.getKeywordStats);
router.get('/api/keywords/content-stats', KeywordController.getContentKeywordStats);

router.get('/live-check', LiveCheckController.getIndex);
router.get('/api/live-check-stream', LiveCheckController.streamCheck);

router.get('/ai-preview', AiController.getPreview);
router.post('/ai-generate', express.json(), AiController.postGenerate);
router.post('/ai-save', express.json(), AiController.postSave);

router.post('/ai/start-auto', express.json(), AiController.startAuto);
router.post('/ai/stop-auto', express.json(), AiController.stopAuto);
router.post('/ai/resume-auto', express.json(), AiController.resumeAuto);
router.get('/ai/progress-stream', AiController.progressStream);
router.post('/ai/apply-to-db', express.json(), AiController.applyToDatabase);

module.exports = router;

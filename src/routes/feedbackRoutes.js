const express = require('express');
const router = express.Router();
const { submitFeedback, submitReport, chatbot } = require('../controllers/feedbackController');
const { protect } = require('../middleware/auth');

router.post('/feedback', submitFeedback);
router.post('/report', protect, submitReport);
router.post('/chatbot', chatbot);

module.exports = router;

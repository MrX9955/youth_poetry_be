const express    = require('express');
const router     = express.Router();
const { protect } = require('../middleware/auth');
const { getConversation, sendMessage, getInbox, editMessage } = require('../controllers/messageController');

router.get('/',           protect, getInbox);
router.get('/:userId',    protect, getConversation);
router.post('/:userId',   protect, sendMessage);
router.put('/:id', protect, editMessage);

module.exports = router;

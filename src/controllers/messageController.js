const Message = require('../models/Message');
const User    = require('../models/User');

// @route  GET /api/messages/:userId
// Returns full conversation between logged-in user and :userId
exports.getConversation = async (req, res, next) => {
  try {
    const me     = req.user._id;
    const other  = req.params.userId;

    // Mark all messages from other→me as read
    await Message.updateMany({ sender: other, receiver: me, read: false }, { read: true });

    const messages = await Message.find({
      $or: [
        { sender: me,    receiver: other },
        { sender: other, receiver: me    },
      ],
    })
      .sort({ createdAt: 1 })
      .limit(100);

    res.status(200).json({ success: true, messages });
  } catch (err) {
    next(err);
  }
};

// @route  POST /api/messages/:userId
// Send a message to :userId
exports.sendMessage = async (req, res, next) => {
  try {
    const { text } = req.body;
    if (!text?.trim()) {
      return res.status(400).json({ success: false, message: 'Message text is required' });
    }

    const receiver = await User.findById(req.params.userId);
    if (!receiver) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    const msg = await Message.create({
      sender:   req.user._id,
      receiver: req.params.userId,
      text:     text.trim(),
    });

    res.status(201).json({ success: true, message: msg });
  } catch (err) {
    next(err);
  }
};

// @route  GET /api/messages
// Returns list of recent conversations (one entry per unique contact)
exports.getInbox = async (req, res, next) => {
  try {
    const me = req.user._id;

    // Get all unique users this account has exchanged messages with
    const sent     = await Message.distinct('receiver', { sender: me });
    const received = await Message.distinct('sender',   { receiver: me });

    const contactIds = [...new Set([...sent.map(String), ...received.map(String)])];

    // For each contact, get the latest message + unread count
    const conversations = await Promise.all(
      contactIds.map(async (contactId) => {
        const latest = await Message.findOne({
          $or: [
            { sender: me,       receiver: contactId },
            { sender: contactId, receiver: me       },
          ],
        }).sort({ createdAt: -1 });

        const unread = await Message.countDocuments({
          sender: contactId, receiver: me, read: false,
        });

        const contact = await User.findById(contactId)
          .select('firstName lastName penName avatar');

        return { contact, latest, unread };
      })
    );

    // Sort by latest message time
    conversations.sort((a, b) =>
      new Date(b.latest?.createdAt || 0) - new Date(a.latest?.createdAt || 0)
    );

    res.status(200).json({ success: true, conversations });
  } catch (err) {
    next(err);
  }
};

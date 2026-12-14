const Feedback = require('../models/Feedback');
const Report = require('../models/Report');

// @route  POST /api/feedback
exports.submitFeedback = async (req, res, next) => {
  try {
    const { name, email, subject, message, rating } = req.body;
    if (!message) return res.status(400).json({ success: false, message: 'Message is required' });

    const feedback = await Feedback.create({
      user: req.user ? req.user._id : undefined,
      name: req.user ? `${req.user.firstName} ${req.user.lastName}` : name,
      email: req.user ? req.user.email : email,
      subject,
      message,
      rating,
    });

    res.status(201).json({ success: true, message: 'Thank you for your feedback!', feedback });
  } catch (err) {
    next(err);
  }
};

// @route  POST /api/report
exports.submitReport = async (req, res, next) => {
  try {
    const { contentType, contentId, reason, description } = req.body;
    if (!contentType || !contentId || !reason) {
      return res.status(400).json({ success: false, message: 'contentType, contentId and reason are required' });
    }

    const report = await Report.create({
      reporter: req.user._id,
      contentType,
      contentId,
      reason,
      description,
    });

    res.status(201).json({ success: true, message: 'Report submitted. Our team will review it.', report });
  } catch (err) {
    next(err);
  }
};

// @route  POST /api/chatbot
exports.chatbot = async (req, res, next) => {
  try {
    const { message } = req.body;
    if (!message) return res.status(400).json({ success: false, message: 'Message required' });

    // Placeholder responses — replace with trained model later
    const responses = {
      hello: "Hello! Welcome to Youth Poetry. How can I help you today?",
      hi: "Hi there! I'm the Youth Poetry assistant. Ask me anything about our platform.",
      help: "I can help you with: uploading poems, managing your profile, sharing short videos, and more!",
      upload: "You can upload poems as text, PDF, or images. Go to the left sidebar and choose your preferred format.",
      video: "To share a short video, click 'Create Short Video' in the sidebar. Supported formats: MP4, MOV, AVI.",
      login: "You can login with your email/password or use Google Sign-In for quick access.",
      signup: "To sign up, click 'Sign Up' on the login page. You'll need to provide your name, email, and a valid ID document.",
      default: "I'm still learning! For now, please use the menu to navigate the platform. Our team will train me soon for more precise answers.",
    };

    const lowerMsg = message.toLowerCase();
    let reply = responses.default;
    for (const key of Object.keys(responses)) {
      if (lowerMsg.includes(key)) {
        reply = responses[key];
        break;
      }
    }

    res.status(200).json({ success: true, reply });
  } catch (err) {
    next(err);
  }
};

const router = require('express').Router();
const { normalizeMobile } = require('../middleware/mobile');
const { createHash } = require('crypto');
const mongoose = require('mongoose');
const mailer = require('nodemailer');
const rateLimit = require('express-rate-limit');
const User = require('../models/User');
const { protect } = require('../middleware/auth');
const { uploadImage, uploadToCloudinary } = require('../config/cloudinary');

const userRef = { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true };
const Event = mongoose.model('Event', new mongoose.Schema({
  host: userRef,
  name: { type: String, required: true, maxlength: 100 },
  address: { type: String, required: true, maxlength: 300 },
  poster: { type: String, required: true },
  posterHash: String,
  revision: { type: Number, default: 0 },
  start: { type: Date, required: true, index: true },
  end: { type: Date, required: true, index: true },
  invitations: [{ user: userRef, status: { type: String, enum: ['pending','accepted','declined'], default: 'pending' }, responded: Date }],
  registrations: [{ user: userRef, name: String, email: String, mobile: String }]
}, { timestamps: true }));

const route = fn => (req, res, next) => fn(req, res).catch(next);
const clean = value => typeof value === 'string' ? value.trim() : '';
const label = u => u.penName || [u.firstName, u.lastName].filter(Boolean).join(' ');
const upcoming = () => ({ start: { $gt: new Date() } });
// Until an organiser supplies an end, retain the old cutoff for legacy events.
const visibleEvents = () => ({ $or: [{ end: { $gt: new Date() } }, { end: null, ...upcoming() }] });
const fields = 'name poster address start end host createdAt revision';
const posterHash = file => createHash('sha256').update(file.buffer).digest('hex');
const savePoster = file => uploadToCloudinary(file.buffer, {
  folder:'youth_poetry/events', resource_type:'image', allowed_formats:['jpg','png','webp','gif']
});
const authorFields = 'firstName lastName penName';
const fail = (res, message, status = 400) => res.status(status).json({ message });
const site = (process.env.FRONTEND_URL || process.env.CLIENT_URL || 'https://youth-poetry-fe.vercel.app').split(',')[0].replace(/\/$/, '');

async function notify(recipient, event, message) {
  const port = Number(process.env.EMAIL_PORT) || 587;
  try {
    const transport = mailer.createTransport({
      host: process.env.EMAIL_HOST, port, secure: port === 465,
      auth: { user: process.env.EMAIL_USER, pass: process.env.EMAIL_PASS },
      connectionTimeout: 5000, greetingTimeout: 5000, socketTimeout: 10000,
    });
    await transport.sendMail({
      from: { name: 'Youth Poetry', address: process.env.EMAIL_USER },
      to: { address: recipient.email },
      subject: 'Youth Poetry — Event update',
      text: [message, event.name, event.start.toUTCString(), ...(event.end ? ['Ends ' + event.end.toUTCString()] : []), event.address,
        'Open Youth Poetry to view the event:', site + '/events?event=' + event.id].join('\n')
    });
    return true;
  } catch {
    console.warn('Event email failed for event', event.id);
    return false;
  }
}

router.get('/', route(async (req,res) => {
  const events = await Event.find(visibleEvents()).select(fields).populate('host',authorFields).sort({start:1}).lean();
  res.json({ events });
}));

router.use(protect);
router.get('/dashboard', route(async (req,res) => {
  const id = req.user.id;
  const events = await Event.find({ $and: [visibleEvents()], $or: [
    {host:id}, {'invitations.user':id}, {'registrations.user':id}
  ] }).select(fields + ' invitations registrations.user').populate('invitations.user',authorFields).sort({start:1});
  res.json({ events: events.map(e => {
    const own = String(e.host) === id;
    const invites = e.invitations.filter(i => i.user && (own || i.user.id === id));
    return {
      _id:e.id, name:e.name, start:e.start, end:e.end, own,
      registered:e.registrations.some(r => String(r.user) === id),
      count:own ? e.registrations.length : undefined,
      invitations:invites.map(i => ({ userId:own ? i.user.id : undefined, name:label(i.user), status:i.status, responded:i.responded }))
    };
  }) });
}));

router.post('/', rateLimit({ windowMs:3600000, max:10, keyGenerator:req=>req.user.id,
  message:{message:'Please wait before creating more events.'} }),
  uploadImage.single('poster'), route(async (req,res) => {
    const name = clean(req.body.name), address = clean(req.body.address);
    const start = new Date(clean(req.body.start));
    const end = new Date(clean(req.body.end));
    if (!name || name.length > 100 || !address || address.length > 300 || !(start > new Date()) || !req.file)
      return fail(res,'Add an event name, future date and time, address and poster.');
    if (!(end > start)) return fail(res,'End date and time must be after the start.');
    if (req.file.size > 4 * 1024 * 1024) return fail(res,'Choose a poster up to 4 MB.');
    let ids;
    try { ids = JSON.parse(req.body.invitees || '[]'); } catch { return fail(res,'Invalid invitees.'); }
    if (!Array.isArray(ids) || ids.length > 20 || !ids.every(id => typeof id === 'string' && /^[a-f\d]{24}$/i.test(id)))
      return fail(res,'Choose up to 20 poets.');
    const poets = await User.find({ _id:{$in:ids,$ne:req.user._id}, isActive:true }).select('email');
    if (poets.length !== ids.length) return fail(res,'Check the selected poets.');
    const image = await savePoster(req.file);
    const event = await Event.create({name,address,start,end,poster:image.secure_url,posterHash:posterHash(req.file),host:req.user._id,
      invitations:poets.map(p => ({user:p._id}))});
    const sent = await Promise.all(poets.map(p => notify(p,event,label(req.user)+' invited you to an event.')));
    res.status(201).json({id:event.id, failedEmails:sent.filter(ok=>!ok).length});
  }));

router.param('id',(req,res,next,id)=> /^[a-f\d]{24}$/i.test(id) ? next() : fail(res,'Invalid event.'));
async function editEvent(req,res) {
  const legacy = req.route.path === '/:id/end';
  const filter = { _id:req.params.id, host:req.user._id, ...visibleEvents() };
  const before = await Event.findOne(filter).select(fields + ' posterHash');
  if (!before) return fail(res,'Only the organiser can edit an active event.',403);
  if (legacy ? !!before.end : Number(req.body.revision) !== before.revision)
    return fail(res,'Event changed. Reload before editing again.',409);
  const name = legacy ? before.name : clean(req.body.name);
  const address = legacy ? before.address : clean(req.body.address);
  const start = legacy ? before.start : new Date(clean(req.body.start));
  const end = new Date(clean(req.body.end));
  if (!name || name.length > 100 || !address || address.length > 300)
    return fail(res,'Enter a valid name and address.');
  if (+start !== +before.start && (!(start > new Date()) || before.start <= new Date()))
    return fail(res,'Only future starts can be rescheduled.');
  if (!(end > start && end > new Date())) return fail(res,'End must be after the start and in the future.');
  const updates = {name,address,start,end};
  const changed = [];
  if (name !== before.name) changed.push('event name');
  if (address !== before.address) changed.push('venue and address');
  if (+start !== +before.start) changed.push('start time');
  if (+end !== +before.end) changed.push('end time');
  if (req.file?.size > 4194304) return fail(res,'Choose a poster up to 4 MB.');
  if (req.file && posterHash(req.file) !== before.posterHash) {
    updates.poster = (await savePoster(req.file)).secure_url;
    updates.posterHash = posterHash(req.file);
    changed.push('poster');
  }
  if (!changed.length) return res.json({changed:false});
  // Compare the edit revision without overwriting concurrent registrations or replies.
  const event = await Event.findOneAndUpdate({
    _id:before._id, host:req.user._id, ...visibleEvents(),
    revision: before.revision || {$in:[0,null]}
  },{$set:updates,$inc:{revision:1}},{new:true,runValidators:true}).select(fields+' registrations.email');
  if (!event) return fail(res,'Event changed. Reload before editing again.',409);
  const recipients = [...new Set(event.registrations.map(r=>r.email.trim().toLowerCase()))];
  const message = 'The organiser updated “'+before.name+'”.\nChanged: '+changed.join(', ')+'.\n\nUpdated details:';
  let sent = 0;
  for (let i=0; i<recipients.length; i+=5) {
    const results = await Promise.all(recipients.slice(i,i+5).map(email=>notify({email},event,message)));
    sent += results.filter(Boolean).length;
  }
  res.json({changed:true, end, sent, failedEmails:recipients.length-sent});
}

router.put('/:id/end',route(editEvent));
router.put('/:id',uploadImage.single('poster'),route(editEvent));

router.put('/:id/respond',route(async (req,res) => {
  const {status} = req.body;
  if (!['accepted','declined'].includes(status)) return fail(res,'Invalid response.');
  const event = await Event.findOneAndUpdate({
    _id:req.params.id,...upcoming(),invitations:{$elemMatch:{user:req.user._id,status:'pending'}}
  },{$set:{'invitations.$.status':status,'invitations.$.responded':new Date()}},{new:true})
    .select(fields).populate('host','email');
  if (!event) return fail(res,'No pending invitation for this event.',409);
  const sent = status !== 'accepted' || (event.host && await notify(event.host,event,label(req.user)+' accepted your invitation.'));
  res.json({status,failedEmails:sent ? 0 : 1});
}));

router.post('/:id/register',route(async (req,res) => {
  const name = clean(req.body.name), mobile = normalizeMobile(req.body.mobile);
  if (!name || name.length > 100 || !mobile || !req.user.email)
    return fail(res,'Enter a name and a valid mobile number.');
  const result = await Event.updateOne({_id:req.params.id,...upcoming(),host:{$ne:req.user._id},
    'registrations.user':{$ne:req.user._id}},
    {$push:{registrations:{name,mobile,user:req.user._id,email:req.user.email}}});
  if (!result.modifiedCount) return fail(res,'Registration unavailable or already completed.',409);
  res.status(201).json({registered:true});
}));

router.get('/:id/attendees',route(async (req,res) => {
  const event = await Event.findOne({_id:req.params.id,host:req.user._id}).select('registrations');
  if (!event) return fail(res,'Event unavailable.',404);
  res.json({attendees:event.registrations.map(({user,name,email,mobile})=>({userId:String(user),name,email,mobile}))});
}));

module.exports = router;

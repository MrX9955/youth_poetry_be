const { parsePhoneNumberFromString } = require('libphonenumber-js/max');

// Older clients submit Indian national numbers without a calling code.
function normalizeMobile(value) {
  if (typeof value !== 'string' || !/^\+?[\d ()-]{1,32}$/.test(value.trim())) return null;
  const phone = parsePhoneNumberFromString(value.trim(), { defaultCountry: 'IN', extract: false });
  if (!phone?.country || !phone.isValid()) return null;
  if (!value.trim().startsWith('+') && !/^\d{10}$/.test(value.replace(/\D/g, ''))) return null;
  if (!['MOBILE', 'FIXED_LINE_OR_MOBILE'].includes(phone.getType())) return null;
  return phone.number;
}

function optionalMobile(req, res, next) {
  const value = req.body?.mobile;
  if (value === undefined || value === '') return next();
  const number = normalizeMobile(value);
  if (!number) return res.status(400).json({ success: false, message: 'Enter a valid mobile number with its country code.' });
  req.body.mobile = number;
  next();
}

module.exports = { normalizeMobile, optionalMobile };

function passwordError(value) {
  if (typeof value !== 'string' || Array.from(value).length < 8) {
    return 'Use at least 8 characters.';
  }
  // bcrypt only uses the first 72 bytes.
  if (Buffer.byteLength(value, 'utf8') > 72) {
    return 'Password exceeds 72 bytes. Shorten it or use fewer multi-byte characters.';
  }
  if (!/\p{Lu}/u.test(value) || !/\p{Ll}/u.test(value) || !/\d/.test(value) || !/[\p{P}\p{S}]/u.test(value)) {
    return 'Include an uppercase letter, a lowercase letter, a digit (0–9) and a special character.';
  }
  for (let i = 1; i < value.length; i++) {
    const a = value[i - 1], b = value[i];
    if (/\d/.test(a) && /\d/.test(b) && Math.abs(Number(a) - Number(b)) <= 1) {
      return 'Avoid adjacent repeated or consecutive digits like 11, 12 or 21.';
    }
  }
  return '';
}

module.exports = field => (req, res, next) => {
  const message = passwordError(req.body?.[field]);
  if (message) return res.status(400).json({ success: false, message });
  next();
};

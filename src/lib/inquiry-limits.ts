export const EMAIL_PATTERN = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[^\s@<>()[\]\\,;:"]+$/;

export const INQUIRY_MAX_LENGTH = {
  name: 50,
  email: 254,
  phone: 30,
  message: 2000,
} as const;

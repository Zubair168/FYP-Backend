const multer = require('multer');
const AppError = require('../utils/AppError');

const ALLOWED_IMAGE_MIMES = [
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
];

const ALLOWED_CSV_MIMES = [
  'text/csv',
  'application/csv',
  'application/vnd.ms-excel',
  'text/plain',
];

const storage = multer.memoryStorage();

const uploadImage = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (ALLOWED_IMAGE_MIMES.includes(file.mimetype)) {
      return cb(null, true);
    }
    return cb(
      new AppError(
        'Invalid file type. Only JPEG, PNG, and WEBP images are allowed.',
        400,
        'INVALID_FILE_TYPE'
      )
    );
  },
});

const uploadCsv = multer({
  storage,
  limits: { fileSize: 2 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const isCsvName = (file.originalname || '').toLowerCase().endsWith('.csv');
    if (ALLOWED_CSV_MIMES.includes(file.mimetype) || isCsvName) {
      return cb(null, true);
    }
    return cb(
      new AppError(
        'Invalid file type. Please upload a valid .csv catalog file.',
        400,
        'INVALID_FILE_TYPE'
      )
    );
  },
});

module.exports = {
  uploadImage,
  uploadCsv,
};

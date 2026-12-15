const express = require('express');
const asyncHandler = require('../../utils/asyncHandler');
const AppError = require('../../utils/AppError');
const { sendSuccess } = require('../../utils/apiResponse');
const { protect } = require('../../middleware/auth');
const { uploadImage } = require('../../middleware/upload');
const { uploadImageBuffer } = require('../../config/cloudinary');

const router = express.Router();

router.post(
  '/image',
  protect,
  uploadImage.single('file'),
  asyncHandler(async (req, res) => {
    if (!req.file) {
      throw new AppError('Please attach an image file in the "file" field', 400, 'FILE_REQUIRED');
    }
    const folder = String(req.body.folder || 'general');
    const baseUrl = `${req.protocol}://${req.get('host')}`;
    const result = await uploadImageBuffer(req.file.buffer, {
      originalname: req.file.originalname,
      mimetype: req.file.mimetype,
      folder,
      baseUrl,
    });

    return sendSuccess(res, {
      statusCode: 201,
      message: 'Image uploaded successfully',
      data: result,
    });
  })
);

module.exports = router;

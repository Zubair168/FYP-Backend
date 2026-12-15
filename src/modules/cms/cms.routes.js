const express = require('express');
const mongoose = require('mongoose');
const asyncHandler = require('../../utils/asyncHandler');
const AppError = require('../../utils/AppError');
const { sendSuccess } = require('../../utils/apiResponse');
const { idOrFieldQuery } = require('../../utils/objectId');
const CmsBanner = require('../../models/CmsBanner');

const router = express.Router();

router.get(
  '/banners',
  asyncHandler(async (req, res) => {
    const banners = await CmsBanner.find({ isActive: true }).sort({ priority: -1, createdAt: -1 });
    return sendSuccess(res, {
      message: 'Active CMS banners retrieved',
      data: { banners },
    });
  })
);

router.post(
  '/banners/:id/click',
  asyncHandler(async (req, res) => {
    const banner = await CmsBanner.findOneAndUpdate(
      idOrFieldQuery(req.params.id, 'slug'),
      { $inc: { clicksCount: 1 } },
      { new: true }
    );
    if (!banner) {
      throw new AppError('Banner not found', 404, 'BANNER_NOT_FOUND');
    }
    return sendSuccess(res, {
      message: 'Banner click recorded',
      data: { clicksCount: banner.clicksCount },
    });
  })
);

module.exports = router;

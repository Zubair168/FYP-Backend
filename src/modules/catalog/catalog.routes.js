const express = require('express');
const controller = require('./catalog.controller');
const { protect, optionalAuth } = require('../../middleware/auth');

const categoriesRouter = express.Router();
categoriesRouter.get('/', controller.getCategories);

const storesRouter = express.Router();
storesRouter.get('/', optionalAuth, controller.getStores);
storesRouter.get('/:id', optionalAuth, controller.getStoreById);
storesRouter.get('/:id/catalog', controller.getStoreCatalog);
storesRouter.post('/:id/follow', protect, controller.followStore);
storesRouter.delete('/:id/follow', protect, controller.unfollowStore);

const productsRouter = express.Router();
productsRouter.get('/', controller.getProducts);
productsRouter.get('/compare', controller.compareProducts);
productsRouter.get('/lookup/barcode/:barcode', controller.lookupByBarcode);
productsRouter.get('/:id', controller.getProductById);

const searchRouter = express.Router();
searchRouter.get('/', optionalAuth, controller.unifiedSearch);
searchRouter.get('/history', protect, controller.getSearchHistory);
searchRouter.delete('/history', protect, controller.clearSearchHistory);

const wishlistRouter = express.Router();
wishlistRouter.use(protect);
wishlistRouter.get('/', controller.getWishlist);
wishlistRouter.post('/:productId', controller.addToWishlist);
wishlistRouter.delete('/:productId', controller.removeFromWishlist);
wishlistRouter.delete('/', controller.clearWishlist);

module.exports = {
  categoriesRouter,
  storesRouter,
  productsRouter,
  searchRouter,
  wishlistRouter,
};

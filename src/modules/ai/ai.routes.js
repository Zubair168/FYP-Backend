const express = require('express');
const { z } = require('zod');
const controller = require('./ai.controller');
const validate = require('../../middleware/validate');
const { protect, optionalAuth, authorize } = require('../../middleware/auth');
const { ROLES } = require('../../constants/enums');

const assistantSchema = z.object({
  message: z.string().trim().min(2, 'Please enter a shopping question').max(400),
  storeSlug: z.string().trim().optional(),
  budget: z.union([z.number(), z.string()]).transform((v) => Number(v)).optional().nullable(),
});

const recipesSchema = z.object({
  ingredients: z.union([
    z.array(z.string().trim().min(1)).max(30),
    z.string().trim().max(400),
  ]),
});

const budgetPlannerSchema = z.object({
  budget: z
    .union([z.number(), z.string()])
    .transform((v) => Number(v))
    .refine((n) => Number.isFinite(n) && n >= 200 && n <= 100000, {
      message: 'Budget must be between Rs. 200 and Rs. 100,000',
    }),
  householdSize: z.union([z.number(), z.string()]).transform((v) => Number(v)).optional(),
  preference: z.string().trim().optional(),
  storeSlug: z.string().trim().optional(),
});

const router = express.Router();

// Customer AI Features (guest-friendly catalog browsing + personalized when signed in)
router.post('/assistant', optionalAuth, validate({ body: assistantSchema }), controller.shoppingAssistant);
router.get('/recommendations', optionalAuth, controller.getRecommendations);
router.post('/recipes', optionalAuth, validate({ body: recipesSchema }), controller.generateRecipes);
router.post('/budget-planner', optionalAuth, validate({ body: budgetPlannerSchema }), controller.planBudget);

// Shopkeeper AI Features
router.get(
  '/shopkeeper/inventory-prediction',
  protect,
  authorize(ROLES.SHOPKEEPER, ROLES.ADMIN),
  controller.getInventoryPrediction
);
router.get(
  '/shopkeeper/sales-forecast',
  protect,
  authorize(ROLES.SHOPKEEPER, ROLES.ADMIN),
  controller.getSalesForecast
);

module.exports = router;

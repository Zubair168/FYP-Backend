const ROLES = {
  CUSTOMER: 'customer',
  SHOPKEEPER: 'shopkeeper',
  RIDER: 'rider',
  ADMIN: 'admin',
};

const ROLE_ALIASES = {
  customer: ROLES.CUSTOMER,
  shopkeeper: ROLES.SHOPKEEPER,
  store_owner: ROLES.SHOPKEEPER,
  mart: ROLES.SHOPKEEPER,
  rider: ROLES.RIDER,
  shopper: ROLES.RIDER,
  admin: ROLES.ADMIN,
  super_admin: ROLES.ADMIN,
  superadmin: ROLES.ADMIN,
};

function normalizeRole(role) {
  if (!role || typeof role !== 'string') return ROLES.CUSTOMER;
  return ROLE_ALIASES[role.trim().toLowerCase()] || role.trim().toLowerCase();
}

const USER_STATUS = {
  ACTIVE: 'active',
  SUSPENDED: 'suspended',
};

const KYC_STATUS = {
  PENDING_SUBMISSION: 'pending_submission',
  PENDING_REVIEW: 'pending_review',
  APPROVED: 'approved',
  REJECTED: 'rejected',
};

const ORDER_STATUS = {
  PLACED: 'placed',
  CONFIRMED: 'confirmed',
  PREPARING: 'preparing',
  UPDATED_STORE_MOD: 'updated_store_mod',
  READY_FOR_PICKUP: 'ready_for_pickup',
  SHOPPER_ASSIGNED: 'shopper_assigned',
  REACHED_MART: 'reached_mart',
  SHOPPING_IN_PROGRESS: 'shopping_in_progress',
  SHOPPING_COMPLETED: 'shopping_completed',
  RECEIPT_SUBMITTED: 'receipt_submitted',
  OUT_FOR_DELIVERY: 'out_for_delivery',
  ARRIVED_AT_DOOR: 'arrived_at_door',
  DELIVERED: 'delivered',
  CANCELLED: 'cancelled',
};

const ACTIVE_ORDER_STATUSES = [
  ORDER_STATUS.PLACED,
  ORDER_STATUS.CONFIRMED,
  ORDER_STATUS.PREPARING,
  ORDER_STATUS.UPDATED_STORE_MOD,
  ORDER_STATUS.READY_FOR_PICKUP,
  ORDER_STATUS.SHOPPER_ASSIGNED,
  ORDER_STATUS.REACHED_MART,
  ORDER_STATUS.SHOPPING_IN_PROGRESS,
  ORDER_STATUS.SHOPPING_COMPLETED,
  ORDER_STATUS.RECEIPT_SUBMITTED,
  ORDER_STATUS.OUT_FOR_DELIVERY,
  ORDER_STATUS.ARRIVED_AT_DOOR,
];

const ORDER_STATUS_LABELS = {
  [ORDER_STATUS.PLACED]: 'Order Placed',
  [ORDER_STATUS.CONFIRMED]: 'Order Confirmed',
  [ORDER_STATUS.PREPARING]: 'Preparing & Packing',
  [ORDER_STATUS.UPDATED_STORE_MOD]: 'Updated (Store Mod)',
  [ORDER_STATUS.READY_FOR_PICKUP]: 'Ready for Pickup',
  [ORDER_STATUS.SHOPPER_ASSIGNED]: 'Rider Assigned',
  [ORDER_STATUS.REACHED_MART]: 'Rider at Store',
  [ORDER_STATUS.SHOPPING_IN_PROGRESS]: 'Shopping in Progress',
  [ORDER_STATUS.SHOPPING_COMPLETED]: 'Shopping Completed',
  [ORDER_STATUS.RECEIPT_SUBMITTED]: 'Receipt Verified',
  [ORDER_STATUS.OUT_FOR_DELIVERY]: 'Out for Delivery',
  [ORDER_STATUS.ARRIVED_AT_DOOR]: 'Arrived at Doorstep',
  [ORDER_STATUS.DELIVERED]: 'Delivered & Confirmed',
  [ORDER_STATUS.CANCELLED]: 'Cancelled',
};

const PAYMENT_METHODS = {
  COD: 'COD',
  RAAST: 'RAAST',
  JAZZCASH: 'JazzCash',
  EASYPAISA: 'EasyPaisa',
  CARD: 'Card',
};

const PAYMENT_STATUS = {
  PENDING: 'Pending',
  PAID: 'Paid',
  REFUNDED: 'Refunded',
  FAILED: 'Failed',
};

const SUBSTITUTION_STATUS = {
  PENDING: 'pending',
  APPROVED: 'approved',
  REJECTED: 'rejected',
};

const SUBSTITUTION_PREFERENCES = [
  'Rider Choice (Best Match)',
  'Call Me Before Any Replacement',
  'Refund / Remove Item Directly',
];

const AUDIT_CATEGORIES = [
  'KYC Approvals',
  'Audits & Payouts',
  'Coupons',
  'Catalog',
  'Security',
  'Settings',
];

const MIN_STORE_ORDER_AMOUNT = 500;

module.exports = {
  MIN_STORE_ORDER_AMOUNT,
  ROLES,
  ROLE_ALIASES,
  normalizeRole,
  USER_STATUS,
  KYC_STATUS,
  ORDER_STATUS,
  ACTIVE_ORDER_STATUSES,
  ORDER_STATUS_LABELS,
  PAYMENT_METHODS,
  PAYMENT_STATUS,
  SUBSTITUTION_STATUS,
  SUBSTITUTION_PREFERENCES,
  AUDIT_CATEGORIES,
};

const mongoose = require('mongoose');

const platformConfigSchema = new mongoose.Schema(
  {
    key: { type: String, unique: true, default: 'default' },
    martCommissionRate: { type: Number, default: 5.0, min: 0, max: 50 },
    platformServiceCommissionRate: { type: Number, default: 10.0, min: 0, max: 50 },
    baseDeliveryFee: { type: Number, default: 100.0, min: 0 },
    perKmRate: { type: Number, default: 25.0, min: 0 },
    freeDeliveryThreshold: { type: Number, default: 3000.0, min: 0 },
    enableRainSurge: { type: Boolean, default: true },
    rainSurgeMultiplier: { type: Number, default: 1.2 },
    riderBasePay: { type: Number, default: 120.0, min: 0 },
    riderKmPay: { type: Number, default: 20.0, min: 0 },
    floatingCashLimit: { type: Number, default: 5000.0, min: 0 },
    autoFreezeRiderWallet: { type: Boolean, default: true },
    maintenanceMode: { type: Boolean, default: false },
    autoDispatchEnabled: { type: Boolean, default: true },
    dispatchRadiusKm: { type: Number, default: 5.0, min: 1, max: 50 },
  },
  { timestamps: true }
);

platformConfigSchema.statics.getSingleton = async function () {
  let config = await this.findOne({ key: 'default' });
  if (!config) {
    config = await this.create({ key: 'default' });
  }
  return config;
};

module.exports = mongoose.model('PlatformConfig', platformConfigSchema);

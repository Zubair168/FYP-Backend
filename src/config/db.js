const dns = require('dns');
const mongoose = require('mongoose');
const env = require('./env');

async function connectDB(uri = env.mongoUri) {
  mongoose.set('strictQuery', true);
  try {
    const conn = await mongoose.connect(uri);
    if (!env.isTest) {
      console.log(`[MongoDB] Connected: ${conn.connection.host}/${conn.connection.name}`);
    }
    return conn;
  } catch (err) {
    // Some local home routers intermittently reject Node's c-ares SRV UDP queries (EREFUSED).
    if (err && (err.code === 'EREFUSED' || err.code === 'ETIMEOUT') && uri.startsWith('mongodb+srv://')) {
      dns.setServers(['8.8.8.8', '1.1.1.1']);
      const conn = await mongoose.connect(uri);
      if (!env.isTest) {
        console.log(`[MongoDB] Connected (fallback DNS): ${conn.connection.host}/${conn.connection.name}`);
      }
      return conn;
    }
    throw err;
  }
}

async function disconnectDB() {
  await mongoose.disconnect();
}

module.exports = { connectDB, disconnectDB };

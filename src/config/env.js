const dotenv = require('dotenv');
const path = require('path');

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

module.exports = {
  PORT: process.env.PORT || 5000,
  NODE_ENV: process.env.NODE_ENV || 'development',
  DATABASE_URL: process.env.DATABASE_URL,
  JWT_SECRET: process.env.JWT_SECRET || 'vktori_legal_secret_key_2024',
  JWT_EXPIRE: process.env.JWT_EXPIRE || '24h',
  CLIENT_URL: process.env.CLIENT_URL || 'http://localhost:3000',
};


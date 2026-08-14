const crypto = require('crypto');

// The key should be 32 bytes for AES-256
const ENCRYPTION_SECRET = process.env.ENCRYPTION_KEY || process.env.JWT_SECRET || 'pilbagen_secret_key_2026_aes_256!';
const ALGORITHM = 'aes-256-gcm';

// Ensure the key is exactly 32 bytes (256 bits)
const KEY = crypto.scryptSync(ENCRYPTION_SECRET, 'pilbagen_salt_gcm', 32);

/**
 * Encrypts a plaintext string using AES-256-GCM.
 * @param {string} text Plaintext string to encrypt.
 * @returns {string} Encrypted string in format: iv:authTag:ciphertext
 */
function encrypt(text) {
  if (!text) return '';
  try {
    const iv = crypto.randomBytes(12); // GCM standard IV size is 12 bytes
    const cipher = crypto.createCipheriv(ALGORITHM, KEY, iv);
    
    let encrypted = cipher.update(text, 'utf8', 'hex');
    encrypted += cipher.final('hex');
    
    const authTag = cipher.getAuthTag().toString('hex');
    
    // Format: iv:authTag:ciphertext
    return `${iv.toString('hex')}:${authTag}:${encrypted}`;
  } catch (err) {
    console.error('Encryption error:', err.message);
    throw new Error('Encryption failed');
  }
}

/**
 * Decrypts a ciphertext string using AES-256-GCM.
 * @param {string} cipherText Encrypted string in format: iv:authTag:ciphertext
 * @returns {string} Decrypted plaintext string
 */
function decrypt(cipherText) {
  if (!cipherText) return '';
  
  try {
    const parts = cipherText.split(':');
    if (parts.length !== 3) {
      // If it's not in the correct format, maybe it's legacy plaintext or corrupted.
      // We return the original string to avoid breaking legacy plaintext passwords.
      return cipherText;
    }
    
    const iv = Buffer.from(parts[0], 'hex');
    const authTag = Buffer.from(parts[1], 'hex');
    const encryptedText = parts[2];
    
    const decipher = crypto.createDecipheriv(ALGORITHM, KEY, iv);
    decipher.setAuthTag(authTag);
    
    let decrypted = decipher.update(encryptedText, 'hex', 'utf8');
    decrypted += decipher.final('utf8');
    
    return decrypted;
  } catch (err) {
    console.error('Decryption error:', err.message);
    // If decryption fails (e.g., auth tag mismatch), fail securely.
    throw new Error('Decryption failed');
  }
}

module.exports = {
  encrypt,
  decrypt,
};

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { v2: cloudinary } = require('cloudinary');
const env = require('./env');

function isCloudinaryConfigured() {
  return Boolean(
    env.cloudinary.cloudName && env.cloudinary.apiKey && env.cloudinary.apiSecret
  );
}

if (isCloudinaryConfigured()) {
  cloudinary.config({
    cloud_name: env.cloudinary.cloudName,
    api_key: env.cloudinary.apiKey,
    api_secret: env.cloudinary.apiSecret,
    secure: true,
  });
}

const LOCAL_UPLOAD_DIR = path.resolve(__dirname, '../../uploads');

function ensureLocalUploadDir(subFolder = '') {
  const target = subFolder
    ? path.join(LOCAL_UPLOAD_DIR, subFolder)
    : LOCAL_UPLOAD_DIR;
  if (!fs.existsSync(target)) {
    fs.mkdirSync(target, { recursive: true });
  }
  return target;
}

/**
 * Uploads an image buffer to Cloudinary when configured; otherwise saves locally
 * under /uploads for friction-free local/test execution.
 */
async function uploadImageBuffer(buffer, { originalname = 'image.jpg', mimetype = 'image/jpeg', folder = 'general', baseUrl = '' } = {}) {
  if (isCloudinaryConfigured()) {
    return new Promise((resolve, reject) => {
      const uploadStream = cloudinary.uploader.upload_stream(
        {
          folder: `${env.cloudinary.folder}/${folder}`,
          resource_type: 'image',
        },
        (error, result) => {
          if (error) return reject(error);
          return resolve({
            url: result.secure_url,
            secure_url: result.secure_url,
            publicId: result.public_id,
            width: result.width,
            height: result.height,
            format: result.format,
            provider: 'cloudinary',
          });
        }
      );
      uploadStream.end(buffer);
    });
  }

  const safeFolder = folder.replace(/[^a-zA-Z0-9_-]/g, '');
  const dir = ensureLocalUploadDir(safeFolder);
  const ext = path.extname(originalname) || (mimetype === 'image/png' ? '.png' : '.jpg');
  const filename = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${ext}`;
  const fullPath = path.join(dir, filename);
  await fs.promises.writeFile(fullPath, buffer);

  const relativePath = safeFolder ? `/uploads/${safeFolder}/${filename}` : `/uploads/${filename}`;
  const url = baseUrl ? `${baseUrl}${relativePath}` : relativePath;

  return {
    url,
    secure_url: url,
    publicId: relativePath,
    width: null,
    height: null,
    format: ext.replace('.', ''),
    provider: 'local',
  };
}

module.exports = {
  cloudinary,
  isCloudinaryConfigured,
  uploadImageBuffer,
  LOCAL_UPLOAD_DIR,
};

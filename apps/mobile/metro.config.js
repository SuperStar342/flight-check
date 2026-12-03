const path = require('node:path');
const { getDefaultConfig } = require('expo/metro-config');
const { FileStore } = require('metro-cache');

const config = getDefaultConfig(__dirname);

// C 盘空间紧张，缓存放在仓库的 .local 里。
config.cacheStores = [new FileStore({ root: path.resolve(__dirname, '../../.local/metro-cache') })];

module.exports = config;

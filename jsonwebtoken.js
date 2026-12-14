const jwt = require('jsonwebtoken');

const CLIENT_ID = '74tPK1ZegDgUOpNzpalgVXPjRUEi5xje52e3a4Zb';
const CLIENT_SECRET = 'MaJ55O70YmX7ikgSPFCKiN4EH5PG8NdnmcovCLRRSDSl4xAyOMcd0IebpMshiwf5xtM2g39JdvyPvSqrGHhoF6cuBPWOQRH7ZmAYAhu9PtKSrRUF0JzgC4RvgKi2sX2Z';

const issuedAt = Math.floor(Date.now() / 1000);

const claims = {
  iss: CLIENT_ID,
  iat: issuedAt,
  custom_profile_id: '1100000001729044',
};

// 6e6c92e2-e524-48d9-a6aa-32bec1828535

const encodedJwt = jwt.sign(claims, Buffer.from(CLIENT_SECRET, 'base64'), { algorithm: 'HS256' });

console.log(encodedJwt);
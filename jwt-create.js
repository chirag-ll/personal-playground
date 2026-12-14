const sign = require('jwt-encode');

function getUnixTimestampUTC() {
  return Math.floor(new Date().getTime() / 1000);
    // return Math.floor(Date.now() / 1000); // cleaner, same result
}

const claims = {
  // serie a - qa
  // "iss": 'YJVvlOml1AhFVNkRm9gwKAgE3iP0fmBjmct2v0oh',
  // Greenppoint - MVP
  // "iss": 'Zl5S9r8m7xwK1g3IVbDawdQl9n1WKxraWzq3za1g',
  // Paysafe Demo - Application
  // "iat": getUnixTimestampUTC() - 300,
  // "iss": '6372l9tCxvqemEwOcFO6VRzqrKexiQBZGS97M6l2',
  // "iss": "6372l9tCxvqemEwOcFO6VRzqrKexiQBZGS97M6l2",
  "iss": "74tPK1ZegDgUOpNzpalgVXPjRUEi5xje52e3a4Zb", // PSG Contents
  "iat": 1792759597,
  "custom_profile_id": "45dd6d69-c222-44e9-aa21-dbcef77ffdd5",
  "exp": 1795351597
}

// const serie_a_client_secret = "Ryv7Sn4GN1CUdNYItCnR1H7NFCS8mgU3Opki-Q9c5r5e-DEPybBklw"; 
//Chirag Admin all apps
// const producer_token = 'uzO9YXh95hM68Z2hmu8S4_en-ECTb9hGlgSN36ZPedzYQkLCx8vQrw';
  // Paysafe Demo - Application
// const producer_token = 'Qnhv-6eiQJVwS6ik4Dv2Qd-rv6BD0nTUhF6CtwXJV5IrmTKuqaPGIg';
const client_secret = "MaJ55O70YmX7ikgSPFCKiN4EH5PG8NdnmcovCLRRSDSl4xAyOMcd0IebpMshiwf5xtM2g39JdvyPvSqrGHhoF6cuBPWOQRH7ZmAYAhu9PtKSrRUF0JzgC4RvgKi2sX2Z";


console.log(sign(claims, client_secret, algorithm = "HS256"));
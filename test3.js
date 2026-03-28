const jwt = require('jsonwebtoken');
const token = jwt.sign({
  account_id: "69c813b937074cc36e9fe428",
  tenant_id: "69c813f937074cc36e9fe42b",
  email: "gino@email.com",
  role: "admin",
  is_service: false
}, "changeme_in_production", { expiresIn: '1h' });
console.log(token);

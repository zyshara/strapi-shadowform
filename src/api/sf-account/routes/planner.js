'use strict';
module.exports = {
  routes: [{
    method:'POST',path:'/internal/planner',handler:'sf-account.planner',
    config:{ auth:false }
  }]
};

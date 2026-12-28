// Official Jest abstract DOM environment, with a supported modern JSDOM package.
const Base = require('@jest/environment-jsdom-abstract').default;
const jsdom = require('jsdom');
module.exports = class TestEnvironment extends Base {
  constructor(config, context) {
    super(config, context, jsdom);
  }
};

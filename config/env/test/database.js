module.exports = () => ({
  connection: {
    client: 'sqlite',
    connection: { filename: '.tmp/accounts-' + process.pid + '.db' },
    useNullAsDefault: true,
  },
});

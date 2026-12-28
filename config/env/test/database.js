module.exports = () => process.env.SF_TEST_PG === '1' ? {
  connection: {
    client:'postgres',
    connection:{host:'127.0.0.1',port:Number(process.env.SF_TEST_PORT),user:'planner_test',
      database:'planner_test_'+process.pid,password:process.env.SF_TEST_PASSWORD,ssl:false},
    pool:{min:0,max:5}
  }
} : ({
  connection: {
    client: 'sqlite',
    connection: { filename: '.tmp/accounts-' + process.pid + '.db' },
    useNullAsDefault: true,
  },
});

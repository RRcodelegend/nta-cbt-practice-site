/* Where the test series keeps its mocks and results. Press Connect at the top of your Supabase project page to see both values.
   They are meant to be public. Never put the "secret" or "service_role" key here: this file can be read by anyone.
   While these are empty, the series page shows only the sample. */
const SERIES = {
  url: '',      // like https://abcdefgh.supabase.co
  key: '',      // starts with sb_publishable_

  /* Students see this only when a mock is marked "free: no".
     Until there is a way to pay AND a way to reach you, no pass is on sale. */
  pass: {
    name: 'All mocks until IAT 2027',
    price: 199,       // in rupees
    upi: '',          // your UPI ID, for example name@okhdfcbank
    payee: '',        // the name students see when they pay it
    payLink: '',      // or a payment page, for example from Razorpay
    whatsapp: '',     // country code and number, digits only: 919876543210
    email: '',
  },
};

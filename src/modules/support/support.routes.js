const express = require('express');
const { sendSuccess } = require('../../utils/apiResponse');

const router = express.Router();

const FAQS = [
  {
    id: 'faq_1',
    question: 'How fast is InstaGrocery delivery?',
    answer: 'Instant Express orders are delivered in 15–35 minutes from nearby partner supermarkets.',
  },
  {
    id: 'faq_2',
    question: 'Can I order from multiple marts at the same time?',
    answer: 'Yes! Add items from multiple marts into one cart (minimum Rs. 500 per mart). Each mart order is picked and delivered by an assigned rider.',
  },
  {
    id: 'faq_3',
    question: 'How does the 4-digit Handover OTP work?',
    answer: 'Share your confidential 4-digit OTP with the rider only after inspecting and receiving all grocery items at your doorstep.',
  },
  {
    id: 'faq_4',
    question: 'What happens if an item is out of stock?',
    answer: 'Your rider suggests a replacement in real time. You can approve or decline and remove it from your bill.',
  },
  {
    id: 'faq_5',
    question: 'Which payment options are supported?',
    answer: 'Cash on Delivery (COD), State Bank RAAST Instant QR (0% fee), JazzCash, EasyPaisa, and Visa/Mastercard/PayPak cards.',
  },
];

router.get('/faqs', (req, res) => {
  return sendSuccess(res, {
    message: 'FAQs retrieved',
    data: { faqs: FAQS, hotline: '+92 300 4762379' },
  });
});

router.get('/legal', (req, res) => {
  return sendSuccess(res, {
    message: 'Legal documents retrieved',
    data: {
      lastUpdated: 'August 2026',
      termsOfService: [
        { title: '1. Introduction', body: 'Welcome to InstaGrocery! By accessing or using our application, you agree to these terms.' },
        { title: '2. User Accounts', body: 'You are responsible for maintaining confidentiality of your credentials and handover OTP.' },
        { title: '3. Orders & Payment', body: 'All orders are subject to store stock availability and verified digital/COD payment.' },
      ],
      privacyPolicy: [
        { title: '1. Data Collection', body: 'We collect profile, delivery address, and payment tokenization metadata.' },
        { title: '2. How We Use Data', body: 'Used strictly to fulfill grocery orders, live GPS tracking, and customer support.' },
        { title: '3. Security', body: 'Protected with bcrypt password hashing, JWT authentication, and HTTPS transport.' },
      ],
    },
  });
});

module.exports = router;

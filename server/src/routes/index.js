const express = require('express');
const { body, param, query } = require('express-validator');

const config = require('../config/env');
const auth = require('../middleware/auth');
const validate = require('../middleware/validate');
const { assertSafeUrl } = require('../utils/urlSafety');

const authController = require('../controllers/authController');
const monitorController = require('../controllers/monitorController');
const incidentController = require('../controllers/incidentController');
const statsController = require('../controllers/statsController');
const publicController = require('../controllers/publicController');

const router = express.Router();

/* ---------- validation chains ---------- */

const idParam = param('id').isMongoId().withMessage('Invalid id');

const safeUrl = (chain) =>
  chain.custom((value) => {
    assertSafeUrl(value, { allowPrivate: config.allowPrivateTargets });
    return true;
  });

const monitorFields = (required) => {
  const opt = (chain) => (required ? chain : chain.optional());
  return [
    opt(body('name').isString().trim().isLength({ min: 1, max: 80 })).withMessage('Name must be 1-80 characters'),
    safeUrl(opt(body('url').isString().trim())),
    body('method').optional().isIn(['GET', 'HEAD']).withMessage('Method must be GET or HEAD'),
    body('intervalSeconds')
      .optional()
      .isInt({ min: config.minIntervalSeconds, max: 86400 })
      .withMessage(`Interval must be between ${config.minIntervalSeconds} and 86400 seconds`)
      .toInt(),
    body('timeoutMs').optional().isInt({ min: 1000, max: 30000 }).withMessage('Timeout must be 1000-30000 ms').toInt(),
    body('expectedStatus').optional().isInt({ min: 100, max: 599 }).withMessage('Expected status must be 100-599').toInt(),
    body('failureThreshold').optional().isInt({ min: 1, max: 10 }).withMessage('Failure threshold must be 1-10').toInt(),
    body('active').optional().isBoolean().withMessage('active must be true or false').toBoolean(),
  ];
};

/* ---------- auth ---------- */

router.post(
  '/auth/register',
  [
    body('name').isString().trim().isLength({ min: 2, max: 60 }).withMessage('Name must be 2-60 characters'),
    body('email').isEmail().withMessage('Enter a valid email').normalizeEmail(),
    body('password').isString().isLength({ min: 8, max: 128 }).withMessage('Password must be at least 8 characters'),
  ],
  validate,
  authController.register
);

router.post(
  '/auth/login',
  [
    body('email').isEmail().withMessage('Enter a valid email').normalizeEmail(),
    body('password').isString().withMessage('Password is required').bail().notEmpty().withMessage('Password is required'),
  ],
  validate,
  authController.login
);

router.get('/auth/me', auth, authController.me);

/* ---------- monitors ---------- */

router.use('/monitors', auth);
router.post('/monitors', monitorFields(true), validate, monitorController.create);
router.get('/monitors', monitorController.list);
router.get('/monitors/:id', idParam, validate, monitorController.get);
router.patch('/monitors/:id', idParam, monitorFields(false), validate, monitorController.update);
router.delete('/monitors/:id', idParam, validate, monitorController.remove);
router.post('/monitors/:id/check', idParam, validate, monitorController.checkNow);
router.get(
  '/monitors/:id/checks',
  idParam,
  query('limit').optional().isInt({ min: 1, max: 200 }).withMessage('limit must be 1-200'),
  validate,
  monitorController.checks
);

/* ---------- incidents & stats ---------- */

router.get(
  '/incidents',
  auth,
  [
    query('status').optional().isIn(['open', 'resolved']).withMessage('status must be open or resolved'),
    query('monitor').optional().isMongoId().withMessage('Invalid monitor id'),
    query('limit').optional().isInt({ min: 1, max: 200 }).withMessage('limit must be 1-200'),
  ],
  validate,
  incidentController.list
);

router.get('/stats/overview', auth, statsController.overview);

/* ---------- public ---------- */

router.get('/public/status/:slug', publicController.statusPage);

module.exports = router;

import { Router } from 'express';
import { AuthController } from '@/modules/auth/auth.controller.js';
import { validateBody } from '@/lib/middleware/validate.js';
import { requireAuth } from '@/lib/security/requireAuth.js';
import { authLimiter } from '@/lib/middleware/rateLimiter.js';
import {
  RegisterDto,
  LoginDto,
  DeleteAccountDto,
  ChangePasswordDto,
  ForgotPasswordDto,
  ResetPasswordDto,
  RefreshTokenDto,
  GoogleLoginDto,
  AppleLoginDto,
} from '@/modules/auth/auth.dto.js';

const router = Router();
const controller = new AuthController();

router.get('/auth/me', requireAuth, controller.me);
router.post('/auth/register', authLimiter, validateBody(RegisterDto), controller.register);
router.post('/auth/login', authLimiter, validateBody(LoginDto), controller.login);
router.post('/auth/refresh', validateBody(RefreshTokenDto), controller.refresh);
router.post(
  '/auth/forgot-password',
  authLimiter,
  validateBody(ForgotPasswordDto),
  controller.forgotPassword
);
router.post(
  '/auth/reset-password',
  authLimiter,
  validateBody(ResetPasswordDto),
  controller.resetPassword
);

router.post('/auth/google', validateBody(GoogleLoginDto), controller.loginWithGoogle);
router.post('/auth/apple', validateBody(AppleLoginDto), controller.loginWithApple);

router.get('/auth/verify-email', controller.verifyEmail);
router.get('/auth/reset-password-link', controller.resetPasswordLink);
router.post('/auth/resend-verify-email', requireAuth, controller.resendVerifyEmail);

router.post(
  '/auth/change-password',
  requireAuth,
  validateBody(ChangePasswordDto),
  controller.changePassword
);
router.delete(
  '/auth/delete-account',
  requireAuth,
  validateBody(DeleteAccountDto),
  controller.deleteAccount
);

export default router;

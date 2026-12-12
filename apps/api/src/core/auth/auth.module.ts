import { Global, Module } from '@nestjs/common';
import { AuthService } from './auth.service.js';
import { DynamicMailer } from './mailer/dynamic.mailer.js';
import { Mailer } from './mailer/mailer.port.js';
import { SessionGuard } from './session.guard.js';

@Global()
@Module({
  providers: [
    AuthService,
    SessionGuard,
    // Resolves SMTP settings per send (platform setting over env) so email can be configured from
    // the admin console with no restart; falls back to the console mailer when none are set.
    { provide: Mailer, useClass: DynamicMailer },
  ],
  exports: [AuthService, SessionGuard, Mailer],
})
export class AuthModule {}

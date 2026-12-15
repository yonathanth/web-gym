import { Global, Module } from "@nestjs/common";
import { CryptoService } from "./crypto.service.js";
import { PasswordService } from "./password.service.js";

@Global()
@Module({
  providers: [CryptoService, PasswordService],
  exports: [CryptoService, PasswordService],
})
export class SecurityModule {}

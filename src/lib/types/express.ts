import type { AuthUser } from "../security/auth.types";

declare global {
    namespace Express {
        interface Request {
            user?: AuthUser;
        }
    }
}

export {};

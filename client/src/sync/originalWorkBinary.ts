import { sha256 } from '@noble/hashes/sha2';
import { bytesToHex } from '@noble/hashes/utils';
import { OriginalWorkExportError } from './originalWorkArchive';

export const ORIGINAL_WORK_READ_CHUNK = 1024 * 1024;
const fixedSecret = /sb_secret_[A-Za-z0-9_-]+|[?&](?:token|access_token|apikey|api_key)=/i;
const tokenCharacter = (code: number) =>
  (code >= 65 && code <= 90) || (code >= 97 && code <= 122) || (code >= 48 && code <= 57) || code === 95 || code === 45;
const refuse = (): never => {
  throw new OriginalWorkExportError();
};

/** The same credential shapes as the inline format, with constant cross-chunk state.
 * Long JWT/userinfo candidates must not grow an unbounded text tail or be forgotten.
 */
class BinaryCredentialScan {
  private tail = '';
  private previous = 0;
  private beforePrevious = 0;
  private jwt = 0;
  private jwtCharacters = false;
  private userinfo = 0;
  private userinfoCharacters = false;

  push(text: string) {
    if (fixedSecret.test(this.tail + text)) refuse();
    this.tail = (this.tail + text).slice(-16);
    for (let i = 0; i < text.length; i++) {
      const ch = text[i],
        code = text.charCodeAt(i);
      this.advanceJwt(ch, code);
      this.advanceUserinfo(ch);
      if (!this.jwt && (this.beforePrevious | 32) === 101 && (this.previous | 32) === 121 && (code | 32) === 106) {
        this.jwt = 1;
        this.jwtCharacters = false;
      }
      if (this.beforePrevious === 58 && this.previous === 47 && code === 47) {
        this.userinfo = 1;
        this.userinfoCharacters = false;
      }
      this.beforePrevious = this.previous;
      this.previous = code;
    }
  }

  private advanceJwt(ch: string, code: number) {
    if (!this.jwt) return;
    if (tokenCharacter(code)) {
      if (this.jwt === 3) refuse();
      this.jwtCharacters = true;
    } else if (ch === '.' && this.jwtCharacters && this.jwt < 3) {
      this.jwt++;
      this.jwtCharacters = false;
    } else this.jwt = 0;
  }

  private advanceUserinfo(ch: string) {
    if (!this.userinfo) return;
    if (ch === '@' && this.userinfo === 2 && this.userinfoCharacters) refuse();
    if (/\s/.test(ch) || ch === '/' || ch === '@') this.userinfo = 0;
    else if (ch === ':' && this.userinfo === 1) {
      this.userinfo = this.userinfoCharacters ? 2 : 0;
      this.userinfoCharacters = false;
    } else this.userinfoCharacters = true;
  }
}

/** Immutable slices only: no whole-file buffer, base64, upload, or database mutation. */
export async function checkedOriginalBinary(blob: Blob, assertCurrent: () => void) {
  const hash = sha256.create(),
    decoder = new TextDecoder(),
    scan = new BinaryCredentialScan();
  try {
    for (let offset = 0; offset < blob.size; offset += ORIGINAL_WORK_READ_CHUNK) {
      assertCurrent();
      const bytes = new Uint8Array(await blob.slice(offset, offset + ORIGINAL_WORK_READ_CHUNK).arrayBuffer());
      assertCurrent();
      hash.update(bytes);
      scan.push(decoder.decode(bytes, { stream: true }));
    }
    scan.push(decoder.decode());
    assertCurrent();
    return bytesToHex(hash.digest());
  } finally {
    hash.destroy();
  }
}

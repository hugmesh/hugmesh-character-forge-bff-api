import { Injectable, inject } from '@angular/core';
import { SessionService } from './session.service';

export interface StickerUploadResult {
  ok: boolean;
  message: string;
}

/**
 * Saves a finished sticker to the signed-in person's own stickers
 * (`POST /bff/user/character/stickers`). The mesh files every sticker under one
 * of the ten named expressions; a custom one goes under the name it started from.
 *
 * The same file lives in hugmesh-character-studio-ui. Change both.
 */
@Injectable({ providedIn: 'root' })
export class StickerPackService {
  private readonly session = inject(SessionService);

  /** Never throws: the caller shows one message per sticker. */
  async upload(expression: string, picture: Blob, drawing?: Blob): Promise<StickerUploadResult> {
    const form = new FormData();
    form.append('file', picture, `${expression}.${picture.type === 'image/gif' ? 'gif' : 'png'}`);
    if (drawing) {
      form.append('svg', drawing, `${expression}.svg`);
    }
    form.append('expression', expression);
    try {
      const res = await fetch('/bff/user/character/stickers', {
        method: 'POST',
        credentials: this.session.credentials,
        body: form,
      });
      if (res.ok) {
        return { ok: true, message: 'Saved. You find it in the sticker list of the chat.' };
      }
      switch (res.status) {
        case 401:
        case 403:
          return { ok: false, message: 'Sign in to save stickers to your account.' };
        case 413:
          return { ok: false, message: 'This sticker is over the 1 MB limit.' };
        case 422:
          return { ok: false, message: 'The content policy blocked this sticker.' };
        case 429:
          return { ok: false, message: 'Too many uploads at once. Try again in a minute.' };
        default:
          return { ok: false, message: `The server refused it (${res.status}).` };
      }
    } catch {
      return { ok: false, message: 'The server could not be reached.' };
    }
  }
}

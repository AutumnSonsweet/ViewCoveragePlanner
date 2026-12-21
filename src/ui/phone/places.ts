/** The parts the large page and the one on a phone have in common, and where each has them. */
import { byId } from '../dom.ts';

interface Place {
  part: HTMLElement;
  /** Stand where the part goes on the large page, and on a phone. */
  home: Comment;
  here: Comment;
}

export class Places {
  private readonly all: Place[] = [];

  /** What stands for a part of the large page until it is brought. */
  for(id: string): Comment {
    const place = {
      part: byId(id),
      home: document.createComment(id),
      here: document.createComment(id),
    };
    place.part.before(place.home);
    this.all.push(place);
    return place.here;
  }

  bring(): void {
    for (const { part, here } of this.all) here.after(part);
  }

  putBack(): void {
    for (const { part, home } of this.all) home.after(part);
  }
}

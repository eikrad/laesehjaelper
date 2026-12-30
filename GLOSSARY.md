# Læsehjælper

Terms for preparing photographed book pages for reading.

## Photo preparation

**Photo acceptance**:
An adult's confirmation that a prepared photo belongs as a page in its originating book. Acceptance is distinct from a successful save on the device.
_Avoid_: Save confirmation

**Unsaved page**:
A page whose latest write to device storage failed. It stays attached to its book for the session and can be retried; it does not survive a reload.
_Avoid_: Lost page, draft page

**Photo batch**:
A group of photos selected together for preparation in one book. A batch can contain accepted photos and photos that have not yet been accepted.


## Reading

**Adult area**:
Reading setup, correcting a page and the workshop: everything behind the “For adults” icon in the reading header.
_Avoid_: Settings (for the whole area), admin

**Parent gate**:
The two-second hold that opens the adult area, or two untimed answers for someone who cannot hold a button. It prevents a child's accidental taps and belongs to the device, not to a reader.
_Avoid_: Lock, parental control

**Opening page**:
The page a book opens on: the one somebody has turned to last. The bar on its cover shows where in the book it lies. It does not say what has been read, since an adult who checks pages moves it too.
_Avoid_: Reading progress, percentage read

## Checking a book

**Check view**:
The part of the workshop where an adult compares a page's photo with its recognised text, page by page. It is a view of the selected page, not a place of its own: links and Back lead to the workshop.
_Avoid_: Editor, review mode

**Guided check**:
Going forwards through the pages that are not checked yet: newly added pages right after their last photo, or the whole book after “Continue checking”. Pages added meanwhile join the ones still to come. It ends at the finish step. “Check text” is not guided: it goes through every page and ends at the overview.
_Avoid_: Wizard, tour

**Finish step**:
The end of a guided check: the book's title, which may be left out, and the way into reading. Like the check view, it is not a place of its own, and a reload leads to the workshop.
_Avoid_: Summary, completion page

**Checked page**:
A recognised page whose text an adult has confirmed against its photo. Recognising the page again takes the check back; correcting the text does not. A check is not a manual correction and does not protect the page when the whole book is recognised again.
_Avoid_: Approved page, finished page

## Storage

**Library**:
The books and pages kept on this device, together with what has not reached device storage yet. Implemented by the book sessions in `src/sessions.ts`.
_Avoid_: Repository, database (for the concept)

**Outstanding work**:
Changes to a book that were asked for and are still on their way to device storage. The app says “Saving …” where it matters and asks before the tab is closed. Work that fails leaves unsaved pages or an unsaved book. It can also be refused, if another tab has changed the book first. The page a book opens on is not work.
_Avoid_: Pending save, dirty state

**Book revision**:
The version of a book's content on this device. It is new after every change an adult makes to the book or a page that makes a difference. A first recognition and the page the book opens on are no such change. A tab may only store a change made from the stored revision.
_Avoid_: Timestamp, page revision (older versions of the app kept one per page)

**Book session**:
One opened copy of a book in one tab, from one book revision, with the changes that tab still has to store. It ends for good when it finds that another tab has changed or deleted the book first.
_Avoid_: Lock, connection

**Outdated tab**:
A tab whose book has been changed or deleted in another tab since it was loaded. It can still show the book, but cannot save changes until it loads the newest version. It says so when an adult comes back to the workshop or starts new work there; a child who reads is not interrupted.
_Avoid_: Conflict, locked book

**Refusal**:
What a book session leaves behind when it ends because of another tab and an adult's work or text would be lost: the reason, and the typed text that was not stored. With text, it stays until the newest version is loaded.
_Avoid_: Conflict, merge

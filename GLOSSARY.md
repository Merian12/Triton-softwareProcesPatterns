# Triton Event Portal

The volunteer and event coordination domain for Triton, where clubs publish events with staffing shifts and volunteers sign up, coordinate, and manage their participation.

## Language

### Roles

**Volunteer**:
A registered participant who browses published events, registers for shifts (optionally bringing guests), tracks personal schedule notes, and communicates with organizers.
_Avoid_: Member, helper, user

**Organizer**:
A club representative who creates, edits, and publishes events, defines shifts and staffing needs, attaches event files, and manages volunteer rosters.
_Avoid_: Coordinator, host, manager

**Admin**:
A privileged organizer who has full organizer capabilities plus the authority to view and demote organizers back to volunteer status.
_Avoid_: Superuser, owner

### Events & Staffing

**Event**:
A scheduled club activity—either in draft or published state—that groups together one or more staffing shifts and optional file attachments.
_Avoid_: Activity, occasion, listing

**Shift**:
A discrete time-bounded work slot within an event with a defined staffing capacity that volunteers can register for.
_Avoid_: Slot, task, duty

**Registration**:
A volunteer's confirmed commitment to a specific shift, which may include a personal note and associated guests, and can be cancelled prior to the event.
_Avoid_: Booking, sign-up, enrollment

**Registration Guest**:
An additional named person brought along by a volunteer under a single shift registration (up to five guests per registration), counting toward shift staffing.
_Avoid_: Plus-one, companion, extra volunteer

### Coordination

**Calendar Note**:
A private, date-specific note saved by a volunteer on their personal shift calendar.
_Avoid_: Reminder, memo, journal entry

**Message**:
An internal direct text communication exchanged between authenticated portal users (such as volunteers and organizers).
_Avoid_: Chat, notification, email

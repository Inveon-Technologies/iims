-- New values for existing lists. PostgreSQL can only use them after this file is committed,
-- so everything that needs them comes in the files after it.

-- Someone who is not a teacher, with chosen areas of work, for one branch or the whole institute.
alter type member_role add value 'team';

alter type message_kind add value 'receipt';
alter type message_kind add value 'refund';
alter type message_kind add value 'notice';
-- Bought on the course page, before the person is a student.
alter type online_purpose add value 'course';
-- A fingerprint or card machine at the branch.
alter type confirm_method add value 'machine';

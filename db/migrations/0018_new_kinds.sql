-- New values for existing lists. PostgreSQL can only use them after this file is committed,
-- so everything that needs them comes in the files after it.

-- Someone who is not a teacher, with chosen areas of work, for one branch or the whole institute.
alter type member_role add value 'team';

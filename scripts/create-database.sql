-- One-time setup, run as the server's admin user. For a live system, choose a strong password.
create role lms_owner login createrole password 'lms_owner';
create database lms owner lms_owner;

import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = 'https://whshsqadrvdinowrpdli.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Indoc2hzcWFkcnZkaW5vd3JwZGxpIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzY0MzE5NDMsImV4cCI6MjA5MjAwNzk0M30.cDU8IyFiOI9JIjPfRWVwjmehPUarPDMpqt-atowTb9w';

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

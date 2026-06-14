-- Add verified column
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS verified BOOLEAN DEFAULT FALSE;

-- Auto-create profile on signup
CREATE OR REPLACE FUNCTION handle_new_user()
RETURNS TRIGGER AS $$
BEGIN
  INSERT INTO public.profiles (id, name, verified)
  VALUES (NEW.id, COALESCE(NEW.raw_user_meta_data->>'name', 'User'), FALSE)
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION handle_new_user();

-- Set verified=true when email confirmed
CREATE OR REPLACE FUNCTION handle_user_confirmed()
RETURNS TRIGGER AS $$
BEGIN
  UPDATE public.profiles SET verified = TRUE, updated_at = NOW()
  WHERE id = NEW.id;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS on_auth_user_confirmed ON auth.users;
CREATE TRIGGER on_auth_user_confirmed
  AFTER UPDATE OF email_confirmed_at ON auth.users
  FOR EACH ROW
  WHEN (NEW.email_confirmed_at IS NOT NULL AND OLD.email_confirmed_at IS NULL)
  EXECUTE FUNCTION handle_user_confirmed();

-- CHATS TABLE
CREATE TABLE IF NOT EXISTS chats (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  title TEXT DEFAULT 'New Chat',
  project_path TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- MESSAGES TABLE
CREATE TABLE IF NOT EXISTS messages (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  chat_id UUID REFERENCES chats(id) ON DELETE CASCADE NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('user', 'assistant', 'tool', 'system')),
  content TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- BLOCKED VERSIONS TABLE
CREATE TABLE IF NOT EXISTS blocked_versions (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  version TEXT NOT NULL UNIQUE,
  reason TEXT DEFAULT 'This version is no longer supported.',
  blocked_at TIMESTAMPTZ DEFAULT NOW()
);

-- RLS for blocked_versions (public read, no public write)
ALTER TABLE blocked_versions ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Anyone can read blocked versions"
  ON blocked_versions FOR SELECT
  USING (true);

-- To block a version, run:
-- INSERT INTO blocked_versions (version, reason) VALUES ('1.0.5', 'Critical security issue. Please update.');

-- To unblock a version, run:
-- DELETE FROM blocked_versions WHERE version = '1.0.5';

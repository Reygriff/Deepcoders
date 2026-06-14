import React, { useState, useEffect } from 'react';
import { supabase } from './supabase';
import Auth from './components/Auth';
import MainLayout from './components/MainLayout';
import './App.css';

const APP_VERSION = '1.0.6';

export default function App() {
  const [session, setSession] = useState(null);
  const [loading, setLoading] = useState(true);
  const [blocked, setBlocked] = useState(null);

  useEffect(() => {
    async function init() {
      const { data } = await supabase
        .from('blocked_versions')
        .select('version, reason')
        .eq('version', APP_VERSION)
        .maybeSingle();

      if (data) {
        setBlocked(data);
        setLoading(false);
        return;
      }

      const { data: { session } } = await supabase.auth.getSession();
      setSession(session);
      setLoading(false);
    }

    init();

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setSession(session);
    });

    return () => subscription.unsubscribe();
  }, []);

  if (loading) {
    return (
      <div className="loading-screen">
        <div className="spinner" />
        <p>Loading Deepcoders...</p>
      </div>
    );
  }

  if (blocked) {
    return (
      <div className="blocked-screen">
        <div className="blocked-card">
          <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="#ef4444" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="12" cy="12" r="10"/>
            <line x1="15" y1="9" x2="9" y2="15"/>
            <line x1="9" y1="9" x2="15" y2="15"/>
          </svg>
          <h1>Version Blocked</h1>
          <p className="blocked-version">Deepcoders v{blocked.version}</p>
          <p className="blocked-reason">{blocked.reason}</p>
          <p className="blocked-action">Please download the latest version from your provider.</p>
        </div>
      </div>
    );
  }

  if (!session) return <Auth />;

  return <MainLayout session={session} />;
}

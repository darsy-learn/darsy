/* ==========================================================================
   Darsy — cloud bridge (Supabase)
   Auth · profiles/roles · products · private pack storage · entitlements
   The UI keeps working without this file (local demo), but accounts, teacher
   uploads and synced purchases need it.
   ========================================================================== */
(function () {
  'use strict';

  var cfg = window.DARSY_SUPABASE || {};
  var client = null;
  if (window.supabase && window.supabase.createClient && cfg.url && cfg.key) {
    client = window.supabase.createClient(cfg.url, cfg.key, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true
      }
    });
  }

  function fail(error, fallback) {
    var e = new Error((error && error.message) || fallback || 'Something went wrong');
    e.cause = error;
    throw e;
  }

  function mapProduct(row) {
    return {
      id: row.id,
      cloud: true,
      ownerId: row.owner_id,
      subject: row.subject || 'Other',
      tag: row.subject || 'Other',
      title: row.title || '',
      level: row.level || 'All levels',
      type: row.type || 'notes',
      price: Number(row.price_egp) || 0,
      oldPrice: row.old_price_egp ? Number(row.old_price_egp) : 0,
      meta: row.meta || '',
      glyph: row.glyph || '',
      gradient: row.gradient || 'g-forest',
      blurb: row.blurb || '',
      includes: Array.isArray(row.includes) ? row.includes : [],
      filePath: row.file_path || '',
      videoUrl: row.video_url || '',
      published: row.published !== false,
      featured: !!row.featured,
      createdAt: row.created_at || ''
    };
  }

  var cloud = {
    enabled: !!client,
    client: client,

    session: function () {
      if (!client) return Promise.resolve(null);
      return client.auth.getSession().then(function (res) {
        return res.data.session || null;
      });
    },

    onChange: function (handler) {
      if (!client) return;
      client.auth.onAuthStateChange(function (event, session) {
        // Defer so the callback can safely call other Supabase methods.
        setTimeout(function () { handler(session || null, event); }, 0);
      });
    },

    signIn: function (email, password) {
      if (!client) return Promise.reject(new Error('Accounts are not configured'));
      return client.auth.signInWithPassword({ email: email, password: password }).then(function (res) {
        if (res.error) fail(res.error, 'Could not sign in');
        return res.data.session;
      });
    },

    signUp: function (name, email, password) {
      if (!client) return Promise.reject(new Error('Accounts are not configured'));
      return client.auth.signUp({
        email: email,
        password: password,
        options: { data: { full_name: name } }
      }).then(function (res) {
        if (res.error) fail(res.error, 'Could not create the account');
        return { session: res.data.session, user: res.data.user };
      });
    },

    signOut: function () {
      if (!client) return Promise.resolve();
      return client.auth.signOut();
    },

    resetPassword: function (email) {
      if (!client) return Promise.reject(new Error('Accounts are not configured'));
      return client.auth.resetPasswordForEmail(email, {
        redirectTo: window.location.origin + window.location.pathname
      }).then(function (res) {
        if (res.error) fail(res.error, 'Could not send the reset email');
        return true;
      });
    },

    updatePassword: function (password) {
      if (!client) return Promise.reject(new Error('Accounts are not configured'));
      return client.auth.updateUser({ password: password }).then(function (res) {
        if (res.error) fail(res.error, 'Could not change the password');
        return res.data && res.data.user;
      });
    },

    profile: function (userId) {
      if (!client) return Promise.resolve(null);
      return client.from('profiles').select('*').eq('id', userId).maybeSingle().then(function (res) {
        if (res.error) return null;
        return res.data;
      });
    },

    listProducts: function () {
      if (!client) return Promise.resolve([]);
      return client.from('products').select('*').order('created_at', { ascending: false }).then(function (res) {
        if (res.error) fail(res.error, 'Could not load the catalogue');
        return (res.data || []).map(mapProduct);
      });
    },

    saveProduct: function (input) {
      if (!client) return Promise.reject(new Error('Accounts are not configured'));
      return client.from('products').insert(input).select('*').single().then(function (res) {
        if (res.error) fail(res.error, 'Could not publish the pack');
        return mapProduct(res.data);
      });
    },

    updateProduct: function (id, patch) {
      if (!client) return Promise.reject(new Error('Accounts are not configured'));
      return client.from('products').update(patch).eq('id', id).select('*').single().then(function (res) {
        if (res.error) fail(res.error, 'Could not update the pack');
        return mapProduct(res.data);
      });
    },

    deleteProduct: function (id) {
      if (!client) return Promise.reject(new Error('Accounts are not configured'));
      return client.from('products').delete().eq('id', id).then(function (res) {
        if (res.error) fail(res.error, 'Could not delete the pack');
      });
    },

    uploadPack: function (productId, file) {
      if (!client) return Promise.reject(new Error('Storage is not configured'));
      var safe = (file.name || 'pack.pdf').replace(/[^a-zA-Z0-9._-]+/g, '-').slice(-70);
      var path = productId + '/' + Date.now().toString(36) + '-' + safe;
      return client.storage.from('packs').upload(path, file, {
        contentType: file.type || 'application/pdf',
        upsert: false
      }).then(function (res) {
        if (res.error) fail(res.error, 'Could not upload the file');
        return path;
      });
    },

    removePack: function (path) {
      if (!client || !path) return Promise.resolve();
      return client.storage.from('packs').remove([path]).catch(function () {});
    },

    signedPackUrl: function (path) {
      if (!client) return Promise.reject(new Error('Storage is not configured'));
      return client.storage.from('packs').createSignedUrl(path, 120).then(function (res) {
        if (res.error) fail(res.error, 'Could not create a download link');
        return res.data.signedUrl;
      });
    },

    listEntitlements: function () {
      if (!client) return Promise.resolve([]);
      return client.from('entitlements').select('product_id, source').then(function (res) {
        if (res.error) return [];
        return res.data || [];
      });
    },

    grantEntitlement: function (productId, source) {
      if (!client) return Promise.reject(new Error('Accounts are not configured'));
      return client.auth.getUser().then(function (res) {
        var user = res.data && res.data.user;
        if (!user) throw new Error('Sign in to keep this pack in your library');
        return client.from('entitlements').insert({
          user_id: user.id,
          product_id: productId,
          source: source || 'demo'
        });
      }).then(function (res) {
        if (res.error && res.error.code !== '23505') fail(res.error, 'Could not save the purchase');
      });
    },

    clearPlusEntitlements: function () {
      if (!client) return Promise.resolve();
      return client.auth.getUser().then(function (res) {
        var user = res.data && res.data.user;
        if (!user) return null;
        return client.from('entitlements').delete().eq('user_id', user.id).eq('source', 'plus');
      }).then(function (res) {
        if (res && res.error) fail(res.error, 'Could not update Plus access');
      });
    },

    listProfiles: function () {
      if (!client) return Promise.resolve([]);
      return client.from('profiles').select('*').order('created_at', { ascending: true }).then(function (res) {
        if (res.error) fail(res.error, 'Could not load people');
        return res.data || [];
      });
    },

    setRole: function (userId, role) {
      if (!client) return Promise.reject(new Error('Accounts are not configured'));
      return client.rpc('set_user_role', { target: userId, new_role: role }).then(function (res) {
        if (res.error) fail(res.error, 'Could not change the role');
      });
    }
  };

  window.DarsyCloud = cloud;
})();

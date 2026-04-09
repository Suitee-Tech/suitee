// Run this script using mongosh:
// mongosh "mongodb://localhost:27017" scripts/rewrite-media-urls.js

const CDN_URL = 'https://cdn.suitee.com.br';

function rewriteUrl(url, type) {
  if (!url) return url;
  
  // Example matches:
  // http://localhost:8080/uploads/avatars/123.jpg
  // https://api.suitee.com.br/uploads/avatars/123.jpg
  const regex = /^https?:\/\/.*\/uploads\/(avatars|logos|documents|attachments)\/(.*)$/;
  const match = url.match(regex);
  
  if (match) {
    const bucketMap = {
      'avatars': 'toca-avatars',
      'logos': 'toca-logos',
      'documents': 'toca-documents',
      'attachments': 'toca-message-attachments'
    };
    const bucket = bucketMap[match[1]];
    if (!bucket) return url;
    
    return `${CDN_URL}/${bucket}/${match[2]}`;
  }
  
  return url;
}

// 1. toca_auth.accounts
use('toca_auth');
db.accounts.find({'individual.avatar_url': {$regex: '/uploads/avatars/'}}).forEach(function(doc) {
  if (doc.individual && doc.individual.avatar_url) {
    const newUrl = rewriteUrl(doc.individual.avatar_url, 'avatars');
    if (newUrl !== doc.individual.avatar_url) {
      db.accounts.updateOne(
        { _id: doc._id },
        { $set: { 'individual.avatar_url': newUrl } }
      );
      print(`Updated account avatar: ${doc._id}`);
    }
  }
});

// 2. toca_core.company_settings
use('toca_core');
db.company_settings.find({'logo_url': {$regex: '/uploads/logos/'}}).forEach(function(doc) {
  const newUrl = rewriteUrl(doc.logo_url, 'logos');
  if (newUrl !== doc.logo_url) {
    db.company_settings.updateOne(
      { _id: doc._id },
      { $set: { 'logo_url': newUrl } }
    );
    print(`Updated company logo: ${doc._id}`);
  }
});

// 3. toca_comm.messages
use('toca_comm');
db.messages.find({'attachments.url': {$regex: '/uploads/attachments/'}}).forEach(function(doc) {
  let updated = false;
  doc.attachments.forEach(att => {
    const newUrl = rewriteUrl(att.url, 'attachments');
    if (newUrl !== att.url) {
      att.url = newUrl;
      updated = true;
    }
  });
  
  if (updated) {
    db.messages.updateOne(
      { _id: doc._id },
      { $set: { attachments: doc.attachments } }
    );
    print(`Updated message attachments: ${doc._id}`);
  }
});

// 4. toca_deal.documents
use('toca_deal');
db.documents.find({'file_url': {$regex: '/uploads/documents/'}}).forEach(function(doc) {
  const newUrl = rewriteUrl(doc.file_url, 'documents');
  if (newUrl !== doc.file_url) {
    
    // Also adjust storage_key to the new format if it's currently a simple filename
    const regex = /^https?:\/\/.*\/uploads\/documents\/(.*)$/;
    const match = doc.file_url.match(regex);
    let newStorageKey = doc.storage_key;
    
    if (match) {
      newStorageKey = match[1]; // Old storage key was usually just the filename or something simple
    }
    
    db.documents.updateOne(
      { _id: doc._id },
      { $set: { 
          'file_url': newUrl,
          'storage_key': newStorageKey 
        } 
      }
    );
    print(`Updated document: ${doc._id}`);
  }
});

print("URL rewrite completed.");

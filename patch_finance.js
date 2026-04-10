const fs = require('fs');
const content = fs.readFileSync('toka/src/app/pages/Finance.tsx', 'utf8');
const lines = content.split('\n');

// 1840 is the button end for Exportar. We need to find it and wrap it.
// The button starts around 1800. Let's find "type: 'repasses'," and wrap its button.

let inButton = false;
let buttonStart = -1;
let buttonEnd = -1;

for (let i = 0; i < lines.length; i++) {
  if (lines[i].includes("type: 'repasses',") && !lines[i-20].includes("Can")) {
     // Find the start of the button
     for (let j = i; j >= 0; j--) {
       if (lines[j].includes("<button") && lines[j].includes("setExportConfig")) {
         buttonStart = j;
         break;
       }
     }
     // Find the end of the button
     for (let j = i; j < lines.length; j++) {
       if (lines[j].includes("</button>")) {
         buttonEnd = j;
         break;
       }
     }
     if (buttonStart !== -1 && buttonEnd !== -1) {
        lines.splice(buttonEnd + 1, 0, '              </Can>');
        lines.splice(buttonStart, 0, '              <Can permission="finance:export">');
        break;
     }
  }
}

const content2 = lines.join('\n');
fs.writeFileSync('toka/src/app/pages/Finance.tsx', content2);

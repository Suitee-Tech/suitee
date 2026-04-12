#!/bin/bash
# extract the block
sed -n '178,221p' /Users/macbookair/toca/toka/src/app/pages/Messages.tsx > block.txt
# delete the block
sed -i '' '178,221d' /Users/macbookair/toca/toka/src/app/pages/Messages.tsx
# insert the block after line 192 (which was originally 236, but since we deleted 44 lines, it's 236 - 44 = 192)
sed -i '' '192r block.txt' /Users/macbookair/toca/toka/src/app/pages/Messages.tsx
rm block.txt

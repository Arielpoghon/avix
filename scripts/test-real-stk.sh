#!/bin/bash
# End-to-end M-Pesa flow test against a running AVIX server.
#   BASE=http://localhost:3000 bash scripts/test-real-stk.sh
# Covers: join → real STK push (real CheckoutRequestID) → Safaricom-format
# callback → wallet credited with receipt → withdrawal (ref, processing→sent).
BASE=${BASE:-http://localhost:3000}
J() { python3 -c "import sys,json;d=json.load(sys.stdin);print($1)"; }
TOK=$(curl -s -m 10 -X POST $BASE/api/join -H 'Content-Type: application/json' -d '{"name":"RealTester"}' | J "d['player']['token']")
[ -z "$TOK" ] && { echo "server not reachable at $BASE"; exit 1; }
DEP=$(curl -s -m 20 -X POST $BASE/api/deposit/start -H 'Content-Type: application/json' -d "{\"phone\":\"0712345678\",\"amount\":200,\"token\":\"$TOK\"}")
echo "push: $DEP"
CHK=$(echo "$DEP" | J "d.get('checkoutId','')")
curl -s -X POST $BASE/api/mpesa/callback -H 'Content-Type: application/json' -d "{\"Body\":{\"stkCallback\":{\"MerchantRequestID\":\"t-1\",\"CheckoutRequestID\":\"$CHK\",\"ResultCode\":0,\"ResultDesc\":\"The service request is processed successfully.\",\"CallbackMetadata\":{\"Item\":[{\"Name\":\"Amount\",\"Value\":200},{\"Name\":\"MpesaReceiptNumber\",\"Value\":\"RCO12345TEST\"}]}}}}"
echo; curl -s "$BASE/api/deposit/status?token=$TOK&checkoutId=$CHK"; echo
curl -s -X POST $BASE/api/withdraw -H 'Content-Type: application/json' -d "{\"phone\":\"0712345678\",\"amount\":100,\"token\":\"$TOK\"}"; echo
curl -s "$BASE/api/me?token=$TOK" | J "'balance: %s KES' % d['player']['balance']"

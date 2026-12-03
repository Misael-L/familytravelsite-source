# Ordinary App with backend-admitted complete bookings

Run the private owned-service operator:

```sh
python3 supabase/tests/booking_native_admission.py \
  --source-state /private/tmp/<verified-recovery-state>.json \
  --origin-config /private/tmp/<reviewed-origin-config>.json \
  --fixture-dir /private/tmp/family-booking-admission-<unique-run>
```

This builds actual index/main/App with the separately bound booking candidate.
Schema231 declares the qualified native controls while retaining all existing
permissions and command validators. It uses real local password/TOTP sessions,
PostgREST and source-owned IndexedDB; it does not install a custom React root,
fabricate successful business responses or insert retained work into the queue.
It exercises actual native author proposals as well as owner review and exact
recovery of product-created originals on desktop and touch phone viewports.

Origins, API keys and credentials are runtime operator inputs. Credentials never
enter Vite. Every request is restricted to owned loopback services; providers,
sockets and service workers are blocked. The final proof freezes App, runner,
operator and compiled inputs. Cleanup removes credentials and only nonce-owned
RAM services, leaving the source recovery database untouched.

This is neither hosted nor exact previous-production artifact qualification.
See the B02e4b2 compatibility gate before proposing production admission.

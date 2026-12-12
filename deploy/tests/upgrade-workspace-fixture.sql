-- Only loaded by the isolated 2.7.0 image-upgrade rehearsal.
BEGIN;
INSERT INTO events(id,slug,name,status,default_locale)
VALUES ('00000000-0000-4000-8000-000000000101','restore-workspace','Restore workspace fixture','ACTIVE','cs');
INSERT INTO users(id,email,display_name)
VALUES ('00000000-0000-4000-8000-000000000102','restore-workspace@example.invalid','Restore workspace operator');
INSERT INTO user_identities(id,user_id,provider_type,provider_subject,password_hash)
VALUES (gen_random_uuid(),'00000000-0000-4000-8000-000000000102','LOCAL','restore-workspace@example.invalid',:'fixture_hash');
INSERT INTO event_memberships(id,event_id,user_id)
VALUES ('00000000-0000-4000-8000-000000000103','00000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000102');
INSERT INTO roles(id,event_id,name,slug)
VALUES ('00000000-0000-4000-8000-000000000104','00000000-0000-4000-8000-000000000101','Restore workspace operator','restore-workspace-operator');
-- Case workspace includes the timeline; typical participant roles already grant timeline.read.
INSERT INTO role_permissions(id,role_id,permission_key,scope)
SELECT gen_random_uuid(),'00000000-0000-4000-8000-000000000104',permission,'EVENT'
FROM unnest(ARRAY['event.read','timeline.read','case.read','evidence.read','document.read','task.read','task.update']) AS permission;
INSERT INTO role_assignments(id,role_id,membership_id)
VALUES (gen_random_uuid(),'00000000-0000-4000-8000-000000000104','00000000-0000-4000-8000-000000000103');
INSERT INTO resources(id,event_id,resource_type,visibility,owner_user_id) VALUES
 ('00000000-0000-4000-8000-000000000105','00000000-0000-4000-8000-000000000101','evidence','EVENT','00000000-0000-4000-8000-000000000102'),
 ('00000000-0000-4000-8000-000000000106','00000000-0000-4000-8000-000000000101','operational_task','EVENT','00000000-0000-4000-8000-000000000102');
INSERT INTO evidence(id,evidence_number,title,evidence_type,status,current_holder_id)
VALUES ('00000000-0000-4000-8000-000000000105','EV-RESTORE-01','Restore evidence fixture','DIGITAL','SECURED','00000000-0000-4000-8000-000000000102');
INSERT INTO operational_tasks(id,event_id,task_number,title,status,source_type,assigned_user_id,created_by_user_id)
VALUES ('00000000-0000-4000-8000-000000000106','00000000-0000-4000-8000-000000000101',
 'RESTORE-01','Task at backup checkpoint','OPEN','MANUAL','00000000-0000-4000-8000-000000000102','00000000-0000-4000-8000-000000000102');
INSERT INTO resources(id,event_id,resource_type,visibility,owner_user_id)
VALUES ('00000000-0000-4000-8000-000000000107','00000000-0000-4000-8000-000000000101',
 'document','EVENT','00000000-0000-4000-8000-000000000102');
INSERT INTO documents(id,event_id,document_number,title,status,original_filename,mime_type,byte_size,object_key,sha256,uploaded_by_user_id,text_extraction_status)
VALUES ('00000000-0000-4000-8000-000000000107','00000000-0000-4000-8000-000000000101',
 'DOC-RESTORE-01','Restore document fixture','DRAFT','checkpoint.txt','text/plain',:'document_bytes',
 'documents/restore-workspace/checkpoint.txt',:'document_hash','00000000-0000-4000-8000-000000000102','EXTRACTED');
INSERT INTO document_versions(id,document_id,version_number,object_key,filename,mime_type,byte_size,sha256,uploaded_by_user_id)
VALUES (gen_random_uuid(),'00000000-0000-4000-8000-000000000107',1,
 'documents/restore-workspace/checkpoint.txt','checkpoint.txt','text/plain',:'document_bytes',
 :'document_hash','00000000-0000-4000-8000-000000000102');
INSERT INTO resources(id,event_id,resource_type,visibility,owner_user_id)
VALUES ('00000000-0000-4000-8000-000000000108','00000000-0000-4000-8000-000000000101',
 'case','EVENT','00000000-0000-4000-8000-000000000102');
INSERT INTO cases(id,case_number,title)
VALUES ('00000000-0000-4000-8000-000000000108','SP-RESTORE-01','Restore case fixture');
INSERT INTO resource_relationships(id,event_id,source_resource_id,target_resource_id,relationship_type)
VALUES ('00000000-0000-4000-8000-000000000109','00000000-0000-4000-8000-000000000101',
 '00000000-0000-4000-8000-000000000108','00000000-0000-4000-8000-000000000105','ATTACHED_TO');
COMMIT;

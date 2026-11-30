export const SCHEMA = {
  HocSinh: ['id','ma_hs','ho_ten','lop','noi_dung','muc_tieu','uu_tien','trang_thai','gv_phu_trach','ngay_xem_lai','cap_nhat_luc','phien_ban','yeu_cau_id','monitor_student_id','monitor_class_id'],
  GiaoVien: ['id','email','ho_ten','lop_duoc_phep','token_sha256','trang_thai','cap_nhat_luc','phien_ban','yeu_cau_id'],
  TietHoc: ['id','giao_vien','lop','mon','ngay','tiet','bat_dau','ket_thuc','phong','si_so','co_so','cap_nhat_luc','yeu_cau_id'],
  DanhGia: ['id','hoc_sinh_id','giao_vien','tiet_id','muc_do','nhan_xet','cap_nhat_luc','yeu_cau_id']
};
export const STATES = ['Đang theo dõi','Đã ổn định','Tạm dừng'];
export const PRIORITIES = ['Thông thường','Cần hỗ trợ sớm'];

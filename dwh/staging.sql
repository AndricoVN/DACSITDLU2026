USE lms_datawarehouse_v2
GO

CREATE TABLE stag_Dim_User (
    SourceUserID BIGINT NOT NULL,
    Username NVARCHAR(100),
    PasswordHash NVARCHAR(255),
    IdNumber NVARCHAR(100),
    FullName NVARCHAR(200),
    Email NVARCHAR(100),
    Department NVARCHAR(255),
    Institution NVARCHAR(255),
    IsSuspended BIT,
    IsStudent BIT,
    CreatedAt DATETIME
);

CREATE TABLE stag_Dim_Course (
    SourceCourseID BIGINT NOT NULL,
    CourseName NVARCHAR(1000),
    CourseShortName NVARCHAR(255),
    CourseCode NVARCHAR(100),
    StartDate DATETIME,
    EndDate DATETIME
);

CREATE TABLE stag_Dim_Assign (
    SourceAssignID BIGINT NOT NULL,
    CourseKey INT,
    AssignName NVARCHAR(1000),
    AllowFromDate DATETIME,
    DueDate DATETIME,
    MaxGrade DECIMAL(10,2),
    IsGroupAssign BIT,
    IsVisible BIT
);

IF OBJECT_ID('dbo.stag_Dim_Quiz', 'U') IS NULL
BEGIN
CREATE TABLE stag_Dim_Quiz (
    SourceQuizID BIGINT NOT NULL,
    CourseKey INT,
    QuizName NVARCHAR(1000),
    TimeOpen DATETIME,
    TimeClose DATETIME,
    TimeLimitMinutes INT,
    MaxGrade DECIMAL(10,2),
    HasGradeItem BIT
);
END
GO

CREATE TABLE stag_Fact_Enrollment (
    SourceEnrollmentID BIGINT,
    UserKey INT,
    CourseKey INT,
    EnrollmentStatus NVARCHAR(20),
    TimeStart DATETIME,
    TimeEnd DATETIME,
    IsActive BIT,
    LastUpdated DATETIME2(7)
);

CREATE TABLE stag_Fact_Course_Grades (
    UserKey INT,
    CourseKey INT,
    DateKey INT,
    RawGrade DECIMAL(10,2),
    MaxGrade DECIMAL(10,2),
    GradeScaled10 DECIMAL(10,2),
    LetterGrade VARCHAR(5),
    GradeClassification NVARCHAR(50),
    IsPassed BIT,
    LastUpdated DATETIME2(7)
);

IF OBJECT_ID('dbo.stag_Fact_Quiz_Grades', 'U') IS NULL
BEGIN
CREATE TABLE stag_Fact_Quiz_Grades (
    UserKey INT,
    QuizKey INT,
    CourseKey INT,
    DateKey INT,
    SourceGradeItemID BIGINT,
    RawGrade DECIMAL(10,2),
    MaxGrade DECIMAL(10,2),
    GradeScaled10 DECIMAL(10,2),
    LetterGrade VARCHAR(5),
    GradeClassification NVARCHAR(50),
    IsPassed BIT,
    LastUpdated DATETIME2(7)
);
END
GO

CREATE TABLE stag_Fact_Assign_Submissions (
    SourceSubmissionID BIGINT,
    UserKey INT,
    AssignKey INT,
    CourseKey INT,
    DateKey INT,
    SubmissionStatus NVARCHAR(20),
    IsLate BIT,
    DaysLate INT,
    Grade DECIMAL(10,2),
    GradeScaled10 DECIMAL(10,2),
    IsPassed BIT,
    SubmissionTime DATETIME,
    DueDate DATETIME,
    AttemptNumber INT,
    LastUpdated DATETIME2(7)
);
GO

IF OBJECT_ID('dbo.stag_Fact_Course_Announcement', 'U') IS NULL
BEGIN
CREATE TABLE stag_Fact_Course_Announcement (
    SourceDiscussionID BIGINT NOT NULL,
    SourceForumID BIGINT,
    CourseKey INT,
    AuthorUserKey INT,
    DateKey INT,
    ForumType NVARCHAR(20),
    Title NVARCHAR(1000),
    Content NVARCHAR(MAX),
    Pinned BIT,
    ReplyCount INT,
    CreatedAt DATETIME,
    ModifiedAt DATETIME,
    LastUpdated DATETIME2(7)
);
END
GO
